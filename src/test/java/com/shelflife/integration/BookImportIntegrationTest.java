package com.shelflife.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.shelflife.dto.BookCreateRequest;
import com.shelflife.dto.BookImportResult;
import com.shelflife.dto.BookImportResult.Status;
import com.shelflife.dto.BookResponse;
import com.shelflife.dto.RegisterRequest;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.repository.BookEntryRepository;
import com.shelflife.repository.UserRepository;
import com.shelflife.security.JwtService;
import com.shelflife.service.AuthService;
import com.shelflife.service.BookImportLimiter;
import com.shelflife.service.BookImportService;
import com.shelflife.service.BookService;
import com.shelflife.service.GoogleBooksService;
import com.shelflife.service.UserService;
import jakarta.validation.Validator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Connection;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Imports books into a real Postgres, including while other requests change the same library.
 */
@SpringBootTest
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named = TestDatabase.URL_VARIABLE, matches = ".+")
@ContextConfiguration(initializers = PersistenceIntegrationTest.TestDatabaseInitializer.class)
class BookImportIntegrationTest {

    @Autowired
    private BookImportService importService;
    @Autowired
    private BookService bookService;
    @Autowired
    private AuthService authService;
    @Autowired
    private JwtService jwtService;
    @Autowired
    private UserRepository userRepository;
    @Autowired
    private BookEntryRepository bookEntryRepository;
    @Autowired
    private ObjectMapper objectMapper;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private TransactionTemplate transaction;
    @Autowired
    private UserService userService;
    @Autowired
    private Validator validator;
    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private GoogleBooksService googleBooksService;

    private String userId;

    @BeforeEach
    void setUp() {
        jdbc.execute((Connection connection) -> {
            TestDatabase.requireTestDatabase(connection);
            return null;
        });
        jdbc.execute("TRUNCATE users CASCADE");
        userId = register("reader@example.com");
    }

    @Test
    void importEndpoint_shouldReturnOneResultPerBook() throws Exception {
        mockMvc.perform(post("/api/books/import")
                        .header("Authorization", "Bearer " + jwtService.generateAccessToken(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"books": [
                                  {"title": "A", "authors": ["X"], "isbn": "?", "shelf": "finished", "rating": 4,
                                   "finishedAt": "2020-02-03", "addedAt": "2020-01-02"},
                                  {"title": "B", "shelf": "reading", "startedAt": "02/03/2020"},
                                  {"title": "a", "authors": ["x"], "shelf": "reading"}
                                ]}"""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.results.length()").value(3))
                .andExpect(jsonPath("$.results[0].index").value(0))
                .andExpect(jsonPath("$.results[0].status").value("CREATED"))
                .andExpect(jsonPath("$.results[0].message").isEmpty())
                .andExpect(jsonPath("$.results[0].book.title").value("A"))
                .andExpect(jsonPath("$.results[0].book.isbn").isEmpty())
                .andExpect(jsonPath("$.results[1].status").value("INVALID"))
                .andExpect(jsonPath("$.results[1].message").value("Invalid value for startedAt"))
                .andExpect(jsonPath("$.results[1].book").isEmpty())
                .andExpect(jsonPath("$.results[2].index").value(2))
                .andExpect(jsonPath("$.results[2].status").value("DUPLICATE"));

        BookResponse saved = bookService.getBooksForUser(userId, 0, 20).getContent().get(0);
        assertEquals(LocalDateTime.of(2020, 1, 2, 0, 0), saved.getCreatedAt());
        assertEquals(LocalDate.of(2020, 2, 3), saved.getFinishedAt());
        assertNull(saved.getStartedAt());
        assertEquals(List.of("X"), saved.getAuthors());
        verifyNoInteractions(googleBooksService);
    }

    @Test
    void importTwice_shouldAddNothing() {
        List<JsonNode> file = new ArrayList<>();
        for (int i = 0; i < 200; i++) {
            file.add(switch (i % 4) {
                case 0 -> book("Book " + i, "Author", "978" + String.format("%010d", i));
                case 1 -> book("Book " + i, "Author", null);
                case 2 -> book("Book " + i, null, "not an isbn");
                default -> book("Book " + i, " ", null);
            });
        }

        assertEquals(Collections.nCopies(200, Status.CREATED), importBooks(file));
        assertEquals(Collections.nCopies(200, Status.DUPLICATE), importBooks(file));
        assertEquals(200, bookEntryRepository.countByUserId(userId));
    }

    @Test
    void importBooks_shouldNotChangeABookTheUserHas() {
        BookResponse existing = bookService.createBook(userId, BookCreateRequest.builder()
                .title("Effective Java").authors(List.of("Joshua Bloch", "Someone")).shelf("finished")
                .isbn("0134685997").rating(5).notes("Mine").pageCount(416).build());

        assertEquals(List.of(Status.DUPLICATE, Status.DUPLICATE, Status.CREATED), importBooks(List.of(
                book("Other", "Other", "9780134685991"),
                book("effective  java", "JOSHUA BLOCH", null),
                book("Effective Java", "Someone", null))));

        BookResponse kept = bookService.getBookForUser(existing.getId(), userId);
        assertEquals("finished", kept.getShelf());
        assertEquals(5, kept.getRating());
        assertEquals("Mine", kept.getNotes());
        assertEquals(List.of("Joshua Bloch", "Someone"), kept.getAuthors());
    }

    @Test
    void importBooks_shouldFindDuplicatesWithinTheRequest() {
        assertEquals(List.of(Status.CREATED, Status.DUPLICATE, Status.DUPLICATE, Status.CREATED), importBooks(List.of(
                book("A", "X", "9780134685991"), book("B", "Y", "0134685997"),
                book("a", "x", null), book("B", "Y", null))));
    }

    @Test
    void importBooks_shouldIgnoreTheBooksOfOthers() {
        List<JsonNode> books = List.of(book("A", "X", "9780134685991"), book("B", "X", null));
        importService.importBooks(register("other@example.com"), books);

        assertEquals(List.of(Status.CREATED, Status.CREATED), importBooks(books));
    }

    @Test
    void importBooks_shouldStoreTheEarliestAndLatestAcceptedDates() {
        importBooks(List.of(objectMapper.valueToTree(Map.of("title", "A", "shelf", "finished",
                "startedAt", "0001-01-01", "finishedAt", "9999-12-31", "addedAt", "0001-01-01"))));

        BookResponse saved = bookService.getBooksForUser(userId, 0, 20).getContent().get(0);
        assertEquals(LocalDate.of(1, 1, 1), saved.getStartedAt());
        assertEquals(LocalDate.of(9999, 12, 31), saved.getFinishedAt());
        assertEquals(LocalDateTime.of(1, 1, 1, 0, 0), saved.getCreatedAt());
        assertEquals("0001-01-01 9999-12-31", jdbc.queryForObject(
                "SELECT started_at || ' ' || finished_at FROM book_entries", String.class));
    }

    @Test
    void importEndpoint_shouldAllowALibraryOfTenThousandBooks() {
        // 50 batches of 200 books, and up to four times as many if long notes make them smaller.
        for (int batch = 0; batch < 200; batch++) {
            assertEquals(List.of(Status.INVALID), importBooks(List.of(objectMapper.nullNode())));
        }
    }

    @Test
    void secondImport_shouldBeRefusedWithoutWaitingForAConnection() {
        List<JsonNode> file = List.of(book("A", "X", null));

        CompletableFuture<List<Status>> first = transaction.execute(status -> {
            jdbc.queryForList("SELECT id FROM users WHERE id = ? FOR UPDATE", userId);
            CompletableFuture<List<Status>> started = inNewThread(() -> importBooks(file));
            TestDatabase.awaitBlockedStatements(jdbc, 1);
            // More than the connection pool holds. None of them waits for the lock.
            List<CompletableFuture<Integer>> others = Stream.generate(() -> inNewThread(() -> importStatus(file)))
                    .limit(20).toList();
            others.forEach(other -> assertEquals(409, join(other)));
            return started;
        });

        assertEquals(List.of(Status.CREATED), join(first));
        assertEquals(List.of(Status.DUPLICATE), importBooks(file));
    }

    @Test
    void importBooks_shouldOnlyLeaveOutTheBookPostgresCannotStore() {
        List<JsonNode> books = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            books.add(book("Book " + i, "X", null));
        }
        books.add(4, book("No \0 in text", "X", null));

        List<Status> statuses = importBooks(books);

        for (int i = 0; i < books.size(); i++) {
            assertEquals(i == 4 ? Status.INVALID : Status.CREATED, statuses.get(i), "book " + i);
        }
        assertEquals(9, bookEntryRepository.countByUserId(userId));
    }

    @Test
    void simultaneousImports_shouldAddEachBookOnce() {
        // Without ISBNs, so that no index catches the duplicates.
        List<JsonNode> file = List.of(book("A", "X", null), book("B", "X", null), book("C", "X", null));

        // A limiter of its own stands for a second app instance, where only the lock helps.
        BookImportService otherInstance = new BookImportService(bookService, userService, userRepository,
                bookEntryRepository, objectMapper, validator, transaction, new BookImportLimiter(1, 60));

        // Holding the user back makes both imports really overlap.
        List<CompletableFuture<List<Status>>> imports = transaction.execute(status -> {
            jdbc.queryForList("SELECT id FROM users WHERE id = ? FOR UPDATE", userId);
            List<CompletableFuture<List<Status>>> started =
                    List.of(inNewThread(() -> importBooks(file)), inNewThread(() -> importBooks(otherInstance, file)));
            TestDatabase.awaitBlockedStatements(jdbc, 2);
            return started;
        });
        List<List<Status>> results = imports.stream().map(this::join).toList();

        assertTrue(results.contains(Collections.nCopies(3, Status.CREATED)), results.toString());
        assertTrue(results.contains(Collections.nCopies(3, Status.DUPLICATE)), results.toString());
        assertEquals(3, bookEntryRepository.countByUserId(userId));
    }

    @Test
    void importBooks_shouldSurviveANormalAddOfTheSameBook() {
        // The add is not committed yet, so the import does not see it and runs into the index.
        CompletableFuture<List<Status>> books = transaction.execute(status -> {
            jdbc.update("INSERT INTO book_entries (id, user_id, isbn, title, shelf) "
                    + "VALUES ('first', ?, '9780132350884', 'B', 'reading')", userId);
            CompletableFuture<List<Status>> started = inNewThread(() -> importBooks(List.of(
                    book("A", "X", "9780134685991"), book("B", "X", "9780132350884"), book("C", "X", null))));
            TestDatabase.awaitBlockedStatements(jdbc, 1);
            return started;
        });

        assertEquals(List.of(Status.CREATED, Status.DUPLICATE, Status.CREATED), join(books));
        assertEquals(3, bookEntryRepository.countByUserId(userId));
    }

    @Test
    void importBooks_shouldSurviveAnIsbnChangedMeanwhile() {
        String bookId = bookService.createBook(userId, BookCreateRequest.builder()
                .title("B").shelf("reading").pageCount(1).isbn("9780261103344").build()).getId();

        CompletableFuture<List<Status>> books = transaction.execute(status -> {
            jdbc.update("UPDATE book_entries SET isbn = '9780132350884' WHERE id = ?", bookId);
            CompletableFuture<List<Status>> started = inNewThread(() -> importBooks(List.of(
                    book("A", "X", null), book("C", "X", "9780132350884"))));
            TestDatabase.awaitBlockedStatements(jdbc, 1);
            return started;
        });

        assertEquals(List.of(Status.CREATED, Status.DUPLICATE), join(books));
    }

    @Test
    void normalAdd_shouldNotDeadlockWithARunningImport() {
        // What an import holds while it saves: the user's row, and the index entry of the new book.
        CompletableFuture<BookResponse> add = transaction.execute(status -> {
            userRepository.findByIdForUpdate(userId);
            CompletableFuture<BookResponse> other = inNewThread(() -> createBook("9780261103344"));
            assertEquals("9780261103344", join(other).getIsbn(), "an import must not hold up other adds");

            jdbc.update("INSERT INTO book_entries (id, user_id, isbn, title, shelf) "
                    + "VALUES ('imported', ?, '9780132350884', 'B', 'reading')", userId);
            CompletableFuture<BookResponse> started = inNewThread(() -> createBook("9780132350884"));
            TestDatabase.awaitBlockedStatements(jdbc, 1);
            return started;
        });

        CompletionException ex = assertThrows(CompletionException.class, () -> join(add));
        assertEquals("BOOK_ALREADY_ON_SHELF", assertInstanceOf(CodedStatusException.class, ex.getCause()).getCode());
    }

    @Test
    void createBook_shouldTreatBothIsbnFormsAsTheSameBook() {
        createBook("0134685997");

        CodedStatusException ex = assertThrows(CodedStatusException.class, () -> createBook("9780134685991"));

        assertEquals("BOOK_ALREADY_ON_SHELF", ex.getCode());
    }

    private BookResponse createBook(String isbn) {
        return bookService.createBook(userId, BookCreateRequest.builder()
                .title("Title").shelf("reading").pageCount(1).isbn(isbn).build());
    }

    private int importStatus(List<JsonNode> books) {
        try {
            MockHttpServletResponse response = mockMvc.perform(post("/api/books/import")
                            .header("Authorization", "Bearer " + jwtService.generateAccessToken(userId))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("books", books))))
                    .andExpect(jsonPath("$.code").value("IMPORT_IN_PROGRESS"))
                    .andReturn().getResponse();
            return response.getStatus();
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }

    private List<Status> importBooks(List<JsonNode> books) {
        return importBooks(importService, books);
    }

    private List<Status> importBooks(BookImportService importService, List<JsonNode> books) {
        return importService.importBooks(userId, books).getResults().stream().map(BookImportResult::getStatus).toList();
    }

    private JsonNode book(String title, String author, String isbn) {
        Map<String, Object> book = new HashMap<>(Map.of("title", title, "shelf", "want-to-read"));
        if (author != null) {
            book.put("authors", List.of(author));
        }
        book.put("isbn", isbn);
        return objectMapper.valueToTree(book);
    }

    private <T> CompletableFuture<T> inNewThread(Supplier<T> action) {
        return CompletableFuture.supplyAsync(action, task -> new Thread(task).start());
    }

    private <T> T join(CompletableFuture<T> future) {
        return future.orTimeout(30, TimeUnit.SECONDS).join();
    }

    private String register(String email) {
        authService.register(RegisterRequest.builder().email(email).password("correct-password").build());
        return userRepository.findByEmailNormalized(email).orElseThrow().getId();
    }
}
