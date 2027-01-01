package com.shelflife.integration;

import com.shelflife.dto.BookCreateRequest;
import com.shelflife.dto.RegisterRequest;
import com.shelflife.service.AuthService;
import com.shelflife.service.BookService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.sql.Connection;
import java.util.List;
import java.util.Map;

import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Exercises planned dates, actual dates and the current page over HTTP against a real Postgres.
 */
@SpringBootTest
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named = TestDatabase.URL_VARIABLE, matches = ".+")
@ContextConfiguration(initializers = PersistenceIntegrationTest.TestDatabaseInitializer.class)
class BookProgressIntegrationTest {

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private AuthService authService;
    @Autowired
    private BookService bookService;
    @Autowired
    private JdbcTemplate jdbc;

    private String token;
    private String bookId;

    @BeforeEach
    void setUp() {
        jdbc.execute((Connection connection) -> {
            TestDatabase.requireTestDatabase(connection);
            return null;
        });
        jdbc.execute("TRUNCATE users CASCADE");
        token = register("reader@example.com");
        String userId = jdbc.queryForObject("SELECT id FROM users", String.class);
        bookId = bookService.createBook(userId, BookCreateRequest.builder()
                .title("Title").authors(List.of("Author")).shelf("reading").rating(4).pageCount(300).build()).getId();
    }

    @Test
    void plannedAndActualDates_shouldBeIndependent() throws Exception {
        send(put(path("/schedule")), "{\"plannedStart\":\"2026-01-01\",\"plannedFinish\":\"2026-01-10\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plannedStart").value("2026-01-01"))
                .andExpect(jsonPath("$.plannedFinish").value("2026-01-10"))
                .andExpect(jsonPath("$.startedAt").value(nullValue()))
                .andExpect(jsonPath("$.finishedAt").value(nullValue()));
        send(put(path("/reading-dates")), "{\"startedAt\":\"2026-01-03\",\"finishedAt\":\"2026-01-20\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.startedAt").value("2026-01-03"))
                .andExpect(jsonPath("$.finishedAt").value("2026-01-20"));
        assertEquals("2026-01-01 2026-01-10 2026-01-03 2026-01-20", storedDates());

        send(delete(path("/schedule")), null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.plannedStart").value(nullValue()))
                .andExpect(jsonPath("$.startedAt").value("2026-01-03"));
        assertEquals("- - 2026-01-03 2026-01-20", storedDates());

        send(get(path("")), null)
                .andExpect(jsonPath("$.title").value("Title"))
                .andExpect(jsonPath("$.authors[0]").value("Author"))
                .andExpect(jsonPath("$.rating").value(4))
                .andExpect(jsonPath("$.plannedFinish").value(nullValue()))
                .andExpect(jsonPath("$.finishedAt").value("2026-01-20"));
    }

    @Test
    void datePuts_shouldClearNullAndMissingDates() throws Exception {
        setAllDates();

        send(put(path("/schedule")), "{\"plannedStart\":null,\"plannedFinish\":\"2026-02-10\"}")
                .andExpect(status().isOk());
        send(put(path("/reading-dates")), "{\"startedAt\":\"2026-02-03\"}").andExpect(status().isOk());
        assertEquals("- 2026-02-10 2026-02-03 -", storedDates());

        send(put(path("/schedule")), "{}").andExpect(status().isOk());
        send(put(path("/reading-dates")), "{}").andExpect(status().isOk());
        assertEquals("- - - -", storedDates());
    }

    @Test
    void finishBeforeStart_shouldBeRejectedEverywhere() throws Exception {
        setAllDates();

        assertInvalidDateRange(put(path("/schedule")),
                "{\"plannedStart\":\"2026-01-10\",\"plannedFinish\":\"2026-01-09\"}");
        assertInvalidDateRange(put(path("/reading-dates")),
                "{\"startedAt\":\"2026-01-10\",\"finishedAt\":\"2026-01-09\"}");
        assertInvalidDateRange(put(path("")), "{\"finishedAt\":\"2026-01-02\",\"notes\":\"Lost\"}");
        assertInvalidDateRange(post("/api/books"), "{\"title\":\"Other\",\"shelf\":\"finished\","
                + "\"startedAt\":\"2026-01-10\",\"finishedAt\":\"2026-01-09\"}");

        assertEquals("2026-01-01 2026-01-10 2026-01-03 2026-01-20", storedDates());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM book_entries WHERE notes IS NULL", Integer.class));
    }

    @Test
    void currentPage_shouldBeStoredAndStayWithinTheKnownPageCount() throws Exception {
        send(put(path("")), "{\"currentPage\":120}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currentPage").value(120));
        send(put(path("")), "{\"currentPage\":301}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        send(put(path("")), "{\"rating\":5}").andExpect(jsonPath("$.currentPage").value(120));
        send(put(path("")), "{\"currentPage\":350,\"pageCount\":400}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currentPage").value(350));
        send(put(path("")), "{\"pageCount\":200}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.pageCount").value(200))
                .andExpect(jsonPath("$.currentPage").value(350));
        assertEquals(350, jdbc.queryForObject("SELECT current_page FROM book_entries", Integer.class));
    }

    @Test
    void movingABookToAnotherShelf_shouldNotFillInDates() throws Exception {
        send(put(path("")), "{\"shelf\":\"finished\"}").andExpect(status().isOk());

        assertEquals("- - - -", storedDates());
    }

    @Test
    void dateEndpoints_shouldBeUserScoped() throws Exception {
        setAllDates();
        String stored = storedDates();
        for (String endpoint : List.of("/schedule", "/reading-dates")) {
            mockMvc.perform(put(path(endpoint)).contentType(MediaType.APPLICATION_JSON).content("{}"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));
        }

        token = register("other@example.com");
        for (String endpoint : List.of("/schedule", "/reading-dates")) {
            send(put(path(endpoint)), "{}")
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("BOOK_NOT_FOUND"));
        }

        assertEquals(stored, storedDates());
    }

    private void setAllDates() throws Exception {
        send(put(path("/schedule")), "{\"plannedStart\":\"2026-01-01\",\"plannedFinish\":\"2026-01-10\"}")
                .andExpect(status().isOk());
        send(put(path("/reading-dates")), "{\"startedAt\":\"2026-01-03\",\"finishedAt\":\"2026-01-20\"}")
                .andExpect(status().isOk());
    }

    private void assertInvalidDateRange(MockHttpServletRequestBuilder request, String body) throws Exception {
        send(request, body)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_DATE_RANGE"));
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String body) throws Exception {
        request.header("Authorization", "Bearer " + token);
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(body);
        }
        return mockMvc.perform(request);
    }

    private String path(String suffix) {
        return "/api/books/" + bookId + suffix;
    }

    private String register(String email) {
        return authService.register(RegisterRequest.builder().email(email).password("correct-password").build())
                .getAccessToken();
    }

    private String storedDates() {
        Map<String, Object> row = jdbc.queryForMap(
                "SELECT planned_start, planned_finish, started_at, finished_at FROM book_entries WHERE id = ?", bookId);
        return String.join(" ", row.values().stream().map(date -> date == null ? "-" : date.toString()).toList());
    }
}
