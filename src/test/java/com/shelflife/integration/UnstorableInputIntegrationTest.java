package com.shelflife.integration;

import com.shelflife.dto.BookCreateRequest;
import com.shelflife.dto.RegisterRequest;
import com.shelflife.service.AuthService;
import com.shelflife.service.BookService;
import com.shelflife.service.ReadingTestService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.net.URI;
import java.sql.Connection;
import java.util.List;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Sends values that JSON and Java allow but Postgres cannot store. They must be refused as invalid
 * rather than fail in the database.
 */
@SpringBootTest
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named = TestDatabase.URL_VARIABLE, matches = ".+")
@ContextConfiguration(initializers = PersistenceIntegrationTest.TestDatabaseInitializer.class)
class UnstorableInputIntegrationTest {

    /** NUL as a JSON escape. */
    private static final String NUL = "a\\u0000b";

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private AuthService authService;
    @Autowired
    private BookService bookService;
    @Autowired
    private ReadingTestService readingTestService;
    @Autowired
    private JdbcTemplate jdbc;

    private String token;
    private String userId;
    private String bookId;

    @BeforeEach
    void setUp() {
        jdbc.execute((Connection connection) -> {
            TestDatabase.requireTestDatabase(connection);
            return null;
        });
        jdbc.execute("TRUNCATE users CASCADE");
        token = authService.register(RegisterRequest.builder()
                .email("reader@example.com").password("correct-password").build()).getAccessToken();
        userId = jdbc.queryForObject("SELECT id FROM users", String.class);
        bookId = bookService.createBook(userId, BookCreateRequest.builder()
                .title("Title").shelf("reading").pageCount(300).build()).getId();
    }

    @Test
    void nulCharacters_shouldBeRefusedInEveryBody() throws Exception {
        for (String field : List.of("googleBookId", "coverImageUrl", "notes", "isbn")) {
            assertRefused(HttpMethod.POST, "/api/books",
                    "{\"title\":\"T\",\"shelf\":\"reading\",\"pageCount\":1,\"" + field + "\":\"" + NUL + "\"}");
        }
        assertInvalid(HttpMethod.POST, "/api/books", "{\"title\":\"" + NUL + "\",\"shelf\":\"reading\"}", "title");
        assertRefused(HttpMethod.POST, "/api/books", "{\"title\":\"T\",\"shelf\":\"" + NUL + "\"}");
        assertRefused(HttpMethod.POST, "/api/books",
                "{\"title\":\"T\",\"shelf\":\"reading\",\"authors\":[\"" + NUL + "\"]}");
        assertInvalid(HttpMethod.PUT, "/api/books/" + bookId, "{\"notes\":\"" + NUL + "\"}", "notes");
        assertRefused(HttpMethod.PUT, "/api/books/" + bookId, "{\"isbn\":\"" + NUL + "\"}");

        assertInvalid(HttpMethod.PUT, "/api/users/me", "{\"displayName\":\"" + NUL + "\"}", "displayName");
        assertInvalid(HttpMethod.PUT, "/api/users/me",
                "{\"email\":\"" + NUL + "@example.com\",\"currentPassword\":\"correct-password\"}", "email");
        String testId = readingTestService.startTest(userId).getId();
        assertRefused(HttpMethod.POST, "/api/reading-tests/" + testId + "/complete",
                "{\"sampleReadSeconds\":75,\"bookEntryIds\":[\"" + NUL + "\"]}");

        assertInvalid(HttpMethod.POST, "/api/auth/login",
                "{\"email\":\"" + NUL + "@example.com\",\"password\":\"correct-password\"}", "email");
        assertInvalid(HttpMethod.POST, "/api/auth/register",
                "{\"email\":\"" + NUL + "@example.com\",\"password\":\"correct-password\"}", "email");
        assertInvalid(HttpMethod.POST, "/api/auth/register", "{\"email\":\"new@example.com\","
                + "\"password\":\"correct-password\",\"displayName\":\"" + NUL + "\"}", "displayName");
        assertInvalid(HttpMethod.POST, "/api/auth/password-reset/request",
                "{\"email\":\"" + NUL + "@example.com\"}", "email");
        // Only the hashes of tokens reach the database.
        send(HttpMethod.POST, "/api/auth/refresh", "{\"refreshToken\":\"" + NUL + "\"}")
                .andExpect(status().isUnauthorized());
        assertRefused(HttpMethod.POST, "/api/auth/password-reset/confirm",
                "{\"token\":\"" + NUL + "\",\"newPassword\":\"correct-password\"}");
    }

    @Test
    void nulCharacters_shouldBeRefusedInPaths() throws Exception {
        for (String path : List.of("/api/books/a%00b", "/api/books/a%00b/ratings", "/api/reading-tests/a%00b",
                "/api/shelves/a%00b")) {
            send(HttpMethod.GET, path, null).andExpect(status().isBadRequest());
        }
    }

    @Test
    void datesPostgresCannotStore_shouldBeRefused() throws Exception {
        for (String date : List.of("-5000-01-01", "0000-12-31", "+10000-01-01", "+999999999-12-31")) {
            for (String field : List.of("startedAt", "finishedAt")) {
                assertInvalid(HttpMethod.POST, "/api/books",
                        "{\"title\":\"T\",\"shelf\":\"reading\",\"" + field + "\":\"" + date + "\"}", field);
                assertInvalid(HttpMethod.PUT, "/api/books/" + bookId, "{\"" + field + "\":\"" + date + "\"}", field);
                assertInvalid(HttpMethod.PUT, "/api/books/" + bookId + "/reading-dates",
                        "{\"" + field + "\":\"" + date + "\"}", field);
            }
            for (String field : List.of("plannedStart", "plannedFinish")) {
                assertInvalid(HttpMethod.PUT, "/api/books/" + bookId + "/schedule",
                        "{\"" + field + "\":\"" + date + "\"}", field);
            }
        }
    }

    @Test
    void createBook_shouldLimitTheNumberOfAuthors() throws Exception {
        String body = "{\"title\":\"T\",\"shelf\":\"reading\",\"pageCount\":1,\"authors\":[\"A\"%s]}";

        send(HttpMethod.POST, "/api/books", body.formatted(",\"A\"".repeat(49))).andExpect(status().isCreated());
        assertInvalid(HttpMethod.POST, "/api/books", body.formatted(",\"A\"".repeat(50)), "authors");
    }

    private void assertInvalid(HttpMethod method, String path, String body, String field) throws Exception {
        assertRefused(method, path, body)
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.validationErrors." + field).exists());
    }

    private ResultActions assertRefused(HttpMethod method, String path, String body) throws Exception {
        return send(method, path, body).andExpect(status().isBadRequest());
    }

    private ResultActions send(HttpMethod method, String path, String body) throws Exception {
        var request = request(method, URI.create(path)).header("Authorization", "Bearer " + token);
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(body);
        }
        return mockMvc.perform(request);
    }
}
