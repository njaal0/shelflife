package com.shelflife.controller;

import com.shelflife.dto.BookImportResponse;
import com.shelflife.dto.BookRatingSummaryResponse;
import com.shelflife.dto.BookResponse;
import com.shelflife.dto.BookSearchResult;
import com.shelflife.dto.PagedResponse;
import com.shelflife.dto.ReadingTestResponse;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.ErrorCodes;
import com.shelflife.filter.JwtAuthFilter;
import com.shelflife.model.ReadingTestStatus;
import com.shelflife.security.ClientIpResolver;
import com.shelflife.security.JwtService;
import com.shelflife.service.BookImportService;
import com.shelflife.service.BookService;
import com.shelflife.service.GoogleBooksService;
import com.shelflife.service.PasswordService;
import com.shelflife.service.ReadingTestService;
import com.shelflife.service.UserService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.server.ResponseStatusException;

import java.util.Collections;
import java.util.List;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.http.HttpStatus.CONFLICT;
import static org.springframework.http.HttpStatus.NOT_FOUND;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {SearchController.class, BookController.class, UserController.class, ReadingTestController.class})
@Import({com.shelflife.config.SecurityConfig.class, JwtAuthFilter.class, JwtService.class, ClientIpResolver.class})
@TestPropertySource(properties = {
        "jwt.secret=a-sufficiently-long-jwt-signing-secret-32+",
        "app.cors.allowed-origins=http://localhost:3000"
})
class ApiAccessControlIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JwtService jwtService;

    @MockBean
    private GoogleBooksService googleBooksService;

    @MockBean
    private BookService bookService;

    @MockBean
    private BookImportService bookImportService;

    @MockBean
    private UserService userService;

    @MockBean
    private PasswordService passwordService;

        @MockBean
        private ReadingTestService readingTestService;

    @Test
    void search_shouldAllowUnauthenticatedRequestWithValidIsbn() throws Exception {
        when(googleBooksService.searchBooks(null, null, null, null, "9780134685991"))
                .thenReturn(List.of(BookSearchResult.builder().googleBookId("g-1").build()));

        mockMvc.perform(get("/api/books/search")
                        .param("isbn", "978-0134685991"))
                .andExpect(status().isOk());
    }

    @Test
    void search_shouldReturnBadRequestWhenNoParametersProvided() throws Exception {
        mockMvc.perform(get("/api/books/search"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void search_shouldReturnBadRequestForInvalidIsbn() throws Exception {
        mockMvc.perform(get("/api/books/search")
                        .param("isbn", "invalid"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void search_shouldReturnBadRequestForYearAlone() throws Exception {
        mockMvc.perform(get("/api/books/search").param("year", "2008"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
    }

    @Test
    void importEndpoint_shouldRejectUnusableRequests() throws Exception {
        for (String books : List.of("{}", "{\"books\": null}", "{\"books\": []}", importOf(201))) {
            mockMvc.perform(post("/api/books/import")
                            .header("Authorization", bearerToken("user-1"))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(books))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                    .andExpect(jsonPath("$.validationErrors.books").exists());
        }
        mockMvc.perform(post("/api/books/import")
                        .header("Authorization", bearerToken("user-1"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"books\": {}}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(bookImportService);
    }

    @Test
    void importEndpoint_shouldPassOnBooksItCannotReadItself() throws Exception {
        when(bookImportService.importBooks(eq("user-1"), any())).thenReturn(new BookImportResponse(List.of()));

        for (String books : List.of(importOf(200), "{\"books\": [null, 1, {\"rating\": \"good\"}]}")) {
            mockMvc.perform(post("/api/books/import")
                            .header("Authorization", bearerToken("user-1"))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(books))
                    .andExpect(status().isOk());
        }
    }

    private String importOf(int books) {
        return "{\"books\": [" + String.join(",", Collections.nCopies(books, "{\"title\": \"T\"}")) + "]}";
    }

    @Test
    void ratings_shouldAllowUnauthenticatedRequest() throws Exception {
        when(bookService.getRatingSummary("book-1")).thenReturn(
                BookRatingSummaryResponse.builder()
                        .googleBookId("book-1")
                        .averageRating(null)
                        .ratingCount(0)
                        .distribution(Map.of(1, 0L, 2, 0L, 3, 0L, 4, 0L, 5, 0L))
                        .build());

        mockMvc.perform(get("/api/books/book-1/ratings"))
                .andExpect(status().isOk());
    }

    @Test
    void protectedEndpoints_shouldRejectMissingAuthorizationAcrossHttpMethods() throws Exception {
        assertUnauthorized(get("/api/shelves"), "Missing Authorization header");
        assertUnauthorized(get("/api/shelves/reading"), "Missing Authorization header");
        assertUnauthorized(get("/api/books/any-id"), "Missing Authorization header");
        assertUnauthorized(post("/api/books")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"), "Missing Authorization header");
        assertUnauthorized(post("/api/books/import")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"), "Missing Authorization header");
        assertUnauthorized(put("/api/books/any-id")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"), "Missing Authorization header");
        assertUnauthorized(delete("/api/books/any-id"), "Missing Authorization header");
        assertUnauthorized(delete("/api/books/any-id/rating"), "Missing Authorization header");
        assertUnauthorized(delete("/api/books/any-id/schedule"), "Missing Authorization header");
        assertUnauthorized(put("/api/books/any-id/schedule")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"), "Missing Authorization header");
        assertUnauthorized(put("/api/books/any-id/reading-dates")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"), "Missing Authorization header");
        assertUnauthorized(post("/api/books/any-id/page-count/lookup"), "Missing Authorization header");
        assertUnauthorized(get("/api/users/me"), "Missing Authorization header");
        assertUnauthorized(put("/api/users/me")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"), "Missing Authorization header");
        assertUnauthorized(put("/api/users/me/password")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"), "Missing Authorization header");
        assertUnauthorized(delete("/api/users/me"), "Missing Authorization header");
        assertUnauthorized(get("/api/reading-tests"), "Missing Authorization header");
        assertUnauthorized(get("/api/reading-tests/test-1"), "Missing Authorization header");
        assertUnauthorized(post("/api/reading-tests/start"), "Missing Authorization header");
        assertUnauthorized(post("/api/reading-tests/test-1/complete")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"), "Missing Authorization header");
        assertUnauthorized(post("/api/reading-tests/test-1/daily-plan")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"), "Missing Authorization header");
    }

    @Test
    void protectedEndpoints_shouldRejectMalformedAuthorizationHeader() throws Exception {
        assertUnauthorized(get("/api/shelves")
                .header("Authorization", "Token not-a-bearer"), "Invalid Authorization header");
    }

    @Test
    void protectedEndpoints_shouldRejectEmptyBearerToken() throws Exception {
        assertUnauthorized(get("/api/shelves")
                .header("Authorization", "Bearer   "), "Missing bearer token");
    }

    @Test
    void protectedEndpoints_shouldRejectInvalidToken() throws Exception {
        assertUnauthorized(get("/api/shelves")
                .header("Authorization", "Bearer not-a-real-jwt"), "Invalid or expired token");
    }

    @Test
    void protectedEndpoints_shouldAllowRequestWithValidToken() throws Exception {
        PagedResponse<BookResponse> emptyPage = PagedResponse.<BookResponse>builder()
                .content(List.of()).page(0).size(20).totalElements(0).totalPages(0).build();
        when(bookService.getBooksForUser("user-1", 0, 20)).thenReturn(emptyPage);

        mockMvc.perform(get("/api/shelves")
                        .header("Authorization", bearerToken("user-1")))
                .andExpect(status().isOk());

        verify(bookService).getBooksForUser("user-1", 0, 20);
    }

    @Test
    void bookEndpoint_shouldEnforceUserScopedAccess() throws Exception {
        BookResponse ownerBook = BookResponse.builder()
                .id("book-1")
                .userId("owner-user")
                .title("Owned Book")
                .shelf("reading")
                .build();

        when(bookService.getBookForUser("book-1", "owner-user")).thenReturn(ownerBook);
        when(bookService.getBookForUser("book-1", "other-user"))
                .thenThrow(new ResponseStatusException(NOT_FOUND, "Book entry not found"));

        mockMvc.perform(get("/api/books/book-1")
                        .header("Authorization", bearerToken("owner-user")))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/books/book-1")
                        .header("Authorization", bearerToken("other-user")))
                .andExpect(status().isNotFound());

        verify(bookService).getBookForUser("book-1", "owner-user");
        verify(bookService).getBookForUser("book-1", "other-user");
    }

    @Test
    void bookUpdateEndpoint_shouldEnforceUserScopedAccess() throws Exception {
        BookResponse updatedBook = BookResponse.builder()
                .id("book-1")
                .userId("owner-user")
                .title("Updated Book")
                .shelf("finished")
                .build();

        when(bookService.updateBook(eq("book-1"), eq("owner-user"), any())).thenReturn(updatedBook);
        when(bookService.updateBook(eq("book-1"), eq("other-user"), any()))
                .thenThrow(new ResponseStatusException(NOT_FOUND, "Book entry not found"));

        mockMvc.perform(put("/api/books/book-1")
                        .header("Authorization", bearerToken("owner-user"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"shelf\":\"finished\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(put("/api/books/book-1")
                        .header("Authorization", bearerToken("other-user"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"shelf\":\"finished\"}"))
                .andExpect(status().isNotFound());

        verify(bookService).updateBook(eq("book-1"), eq("owner-user"), any());
        verify(bookService).updateBook(eq("book-1"), eq("other-user"), any());
    }

    @Test
    void bookDeleteEndpoint_shouldEnforceUserScopedAccess() throws Exception {
        doThrow(new ResponseStatusException(NOT_FOUND, "Book entry not found"))
                .when(bookService).deleteBook("book-1", "other-user");

        mockMvc.perform(delete("/api/books/book-1")
                        .header("Authorization", bearerToken("owner-user")))
                .andExpect(status().isNoContent());

        mockMvc.perform(delete("/api/books/book-1")
                        .header("Authorization", bearerToken("other-user")))
                .andExpect(status().isNotFound());

        verify(bookService).deleteBook("book-1", "owner-user");
        verify(bookService).deleteBook("book-1", "other-user");
    }

    @Test
    void bookUnscheduleEndpoint_shouldEnforceUserScopedAccess() throws Exception {
        BookResponse unscheduled = BookResponse.builder()
                .id("book-1")
                .userId("owner-user")
                .title("Unscheduled Book")
                .shelf("reading")
                .build();

        when(bookService.unscheduleBook("book-1", "owner-user")).thenReturn(unscheduled);
        when(bookService.unscheduleBook("book-1", "other-user"))
                .thenThrow(new ResponseStatusException(NOT_FOUND, "Book entry not found"));

        mockMvc.perform(delete("/api/books/book-1/schedule")
                        .header("Authorization", bearerToken("owner-user")))
                .andExpect(status().isOk());

        mockMvc.perform(delete("/api/books/book-1/schedule")
                        .header("Authorization", bearerToken("other-user")))
                .andExpect(status().isNotFound());

        verify(bookService).unscheduleBook("book-1", "owner-user");
        verify(bookService).unscheduleBook("book-1", "other-user");
    }

    @Test
    void bookPageCountLookupEndpoint_shouldEnforceUserScopedAccess() throws Exception {
        when(bookService.lookupPageCount("book-1", "owner-user"))
                .thenReturn(BookResponse.builder().id("book-1").pageCount(464).build());
        when(bookService.lookupPageCount("book-1", "other-user"))
                .thenThrow(new ResponseStatusException(NOT_FOUND, "Book entry not found"));

        mockMvc.perform(post("/api/books/book-1/page-count/lookup")
                        .header("Authorization", bearerToken("owner-user")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.pageCount").value(464));

        mockMvc.perform(post("/api/books/book-1/page-count/lookup")
                        .header("Authorization", bearerToken("other-user")))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("BOOK_NOT_FOUND"));
    }

    @Test
    void bookWriteEndpoints_shouldRejectPageCountOutOfRange() throws Exception {
        for (int pageCount : new int[]{0, 50001}) {
            mockMvc.perform(post("/api/books")
                            .header("Authorization", bearerToken("owner-user"))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"title\":\"T\",\"shelf\":\"reading\",\"pageCount\":" + pageCount + "}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.validationErrors.pageCount").exists());
            mockMvc.perform(put("/api/books/book-1")
                            .header("Authorization", bearerToken("owner-user"))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"pageCount\":" + pageCount + "}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.validationErrors.pageCount").exists());
        }
    }

    @Test
    void bookWriteEndpoints_shouldRejectValuesTooLongForTheirColumns() throws Exception {
        String tooLong = "x".repeat(256);
        mockMvc.perform(post("/api/books")
                        .header("Authorization", bearerToken("owner-user"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"T\",\"shelf\":\"reading\",\"googleBookId\":\"" + tooLong
                                + "\",\"authors\":[\"Fine\",\"" + tooLong + "\"]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.validationErrors.googleBookId").exists())
                .andExpect(jsonPath("$.validationErrors['authors[1]']").exists());
    }

    @Test
    void bookUpdateEndpoint_shouldRejectCurrentPageOutOfRange() throws Exception {
        for (int currentPage : new int[]{-1, 50001}) {
            mockMvc.perform(put("/api/books/book-1")
                            .header("Authorization", bearerToken("owner-user"))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"currentPage\":" + currentPage + "}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.validationErrors.currentPage").exists());
        }
    }

    @Test
    void readingTestGetEndpoint_shouldEnforceUserScopedAccess() throws Exception {
        ReadingTestResponse ownerTest = ReadingTestResponse.builder()
                .id("test-1")
                .status(ReadingTestStatus.SCORED)
                .build();

        when(readingTestService.getTestForUser("test-1", "owner-user")).thenReturn(ownerTest);
        when(readingTestService.getTestForUser("test-1", "other-user"))
                .thenThrow(new ResponseStatusException(NOT_FOUND, "Reading test not found"));

        mockMvc.perform(get("/api/reading-tests/test-1")
                        .header("Authorization", bearerToken("owner-user")))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/reading-tests/test-1")
                        .header("Authorization", bearerToken("other-user")))
                .andExpect(status().isNotFound());

        verify(readingTestService).getTestForUser("test-1", "owner-user");
        verify(readingTestService).getTestForUser("test-1", "other-user");
    }

    private void assertUnauthorized(MockHttpServletRequestBuilder requestBuilder,
                                    String expectedMessage) throws Exception {
        mockMvc.perform(requestBuilder)
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHORIZED"))
                .andExpect(jsonPath("$.message").value(expectedMessage));
    }

    private String bearerToken(String userId) {
        return "Bearer " + jwtService.generateAccessToken(userId);
    }

    @Test
    void bookWriteEndpoints_shouldAcceptPageCountAtTheLimits() throws Exception {
        for (int pageCount : new int[]{1, 50000}) {
            mockMvc.perform(post("/api/books")
                            .header("Authorization", bearerToken("owner-user"))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"title\":\"T\",\"shelf\":\"reading\",\"pageCount\":" + pageCount + "}"))
                    .andExpect(status().isCreated());
            mockMvc.perform(put("/api/books/book-1")
                            .header("Authorization", bearerToken("owner-user"))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"pageCount\":" + pageCount + "}"))
                    .andExpect(status().isOk());
        }
    }

    @Test
    void bookWriteEndpoints_shouldRejectFractionsForWholeNumbers() throws Exception {
        for (String field : new String[]{"currentPage", "pageCount", "rating"}) {
            mockMvc.perform(put("/api/books/book-1")
                            .header("Authorization", bearerToken("owner-user"))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"" + field + "\":1.5}"))
                    .andExpect(status().isBadRequest());
        }
    }

    @Test
    void bookClearRatingEndpoint_shouldEnforceUserScopedAccess() throws Exception {
        when(bookService.clearRating("book-1", "owner-user"))
                .thenReturn(BookResponse.builder().id("book-1").title("Unrated Book").build());
        when(bookService.clearRating("book-1", "other-user"))
                .thenThrow(new ResponseStatusException(NOT_FOUND, "Book entry not found"));

        mockMvc.perform(delete("/api/books/book-1/rating")
                        .header("Authorization", bearerToken("owner-user")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value("book-1"))
                .andExpect(jsonPath("$.rating").isEmpty());

        mockMvc.perform(delete("/api/books/book-1/rating")
                        .header("Authorization", bearerToken("other-user")))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("BOOK_NOT_FOUND"));
    }

    @Test
    void conflicts_shouldReturnTheCodeCarriedByTheException() throws Exception {
        when(bookService.createBook(eq("owner-user"), any())).thenThrow(new CodedStatusException(
                CONFLICT, ErrorCodes.BOOK_ALREADY_ON_SHELF, "Book is already on your shelf"));
        when(readingTestService.completeTest(any(), any(), any(), any())).thenThrow(new CodedStatusException(
                CONFLICT, ErrorCodes.INVALID_READING_TEST_STATE, "Only in-progress tests can be completed"));

        mockMvc.perform(post("/api/books")
                        .header("Authorization", bearerToken("owner-user"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"T\",\"shelf\":\"reading\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("BOOK_ALREADY_ON_SHELF"))
                .andExpect(jsonPath("$.message").value("Book is already on your shelf"));

        mockMvc.perform(post("/api/reading-tests/test-1/complete")
                        .header("Authorization", bearerToken("owner-user"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sampleReadSeconds\":75}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INVALID_READING_TEST_STATE"));
    }
}
