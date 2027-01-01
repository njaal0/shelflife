package com.shelflife.integration;

import com.shelflife.dto.BookCreateRequest;
import com.shelflife.dto.BookReadingDatesRequest;
import com.shelflife.dto.BookResponse;
import com.shelflife.dto.BookScheduleRequest;
import com.shelflife.dto.BookUpdateRequest;
import com.shelflife.dto.LoginRequest;
import com.shelflife.dto.PagedResponse;
import com.shelflife.dto.ReadingTestResponse;
import com.shelflife.dto.RegisterRequest;
import com.shelflife.dto.UserUpdateRequest;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.DuplicateEmailException;
import com.shelflife.model.ReadingTestStatus;
import com.shelflife.model.User;
import com.shelflife.repository.BookEntryRepository;
import com.shelflife.repository.UserRepository;
import com.shelflife.service.AuthService;
import com.shelflife.service.BookService;
import com.shelflife.service.GoogleBooksService;
import com.shelflife.service.ReadingTestService;
import com.shelflife.service.UserService;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.boot.test.util.TestPropertyValues;
import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Connection;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import java.util.function.IntFunction;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

/**
 * Exercises the services against a real Postgres with the schema built by Flyway, covering what
 * mocked repositories cannot: queries, constraints, transactions, and overlapping requests.
 */
@SpringBootTest
@EnabledIfEnvironmentVariable(named = TestDatabase.URL_VARIABLE, matches = ".+")
@ContextConfiguration(initializers = PersistenceIntegrationTest.TestDatabaseInitializer.class)
class PersistenceIntegrationTest {

    private static final String PASSWORD = "correct-password";

    @Autowired
    private AuthService authService;
    @Autowired
    private UserService userService;
    @Autowired
    private BookService bookService;
    @Autowired
    private ReadingTestService readingTestService;
    @Autowired
    private UserRepository userRepository;
    @Autowired
    private BookEntryRepository bookEntryRepository;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private TransactionTemplate transaction;
    @Autowired
    private EntityManagerFactory entityManagerFactory;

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
        // An unstubbed mock returns 0, which the real service never does.
        when(googleBooksService.getPageCount(any())).thenReturn(null);
    }

    @Test
    void login_shouldNotOverwriteSpeedSavedMeanwhile() {
        transaction.executeWithoutResult(status -> {
            loadUser();
            inAnotherTransaction(() -> userService.saveWordsPerMinute(userId, 250.0));
            authService.login(LoginRequest.builder().email("reader@example.com").password(PASSWORD).build());
        });

        assertEquals(250.0, loadUser().getWordsPerMinute());
    }

    @Test
    void login_shouldStoreLastLogin() {
        jdbc.update("UPDATE users SET last_login_at = NULL");

        authService.login(LoginRequest.builder().email("reader@example.com").password(PASSWORD).build());

        assertNotNull(loadUser().getLastLoginAt());
    }

    @Test
    void updateProfile_shouldNotOverwriteSpeedSavedMeanwhile() {
        transaction.executeWithoutResult(status -> {
            loadUser();
            inAnotherTransaction(() -> userService.saveWordsPerMinute(userId, 250.0));
            userService.updateProfile(userId, UserUpdateRequest.builder().displayName("New Name").build());
        });

        User user = loadUser();
        assertEquals(250.0, user.getWordsPerMinute());
        assertEquals("New Name", user.getDisplayName());
    }

    @Test
    void saveReadingValues_shouldAlsoSetUpdatedAt() {
        jdbc.update("UPDATE users SET updated_at = NULL");
        userService.saveWordsPerMinute(userId, 250.0);
        assertNotNull(loadUser().getUpdatedAt());

        jdbc.update("UPDATE users SET updated_at = NULL");
        userService.saveDailyReadingMinutes(userId, 30);
        assertNotNull(loadUser().getUpdatedAt());
        assertEquals(30, loadUser().getDailyReadingMinutes());
    }

    @Test
    void completeAndDailyPlan_shouldWorkWithBooks() {
        String counted = createBook("g-1", 416).getId();
        String uncounted = createBook("g-2", null).getId();
        String testId = readingTestService.startTest(userId).getId();

        readingTestService.completeTest(userId, testId, 75, List.of(counted, uncounted));
        readingTestService.applyDailyPlan(userId, testId, 45);

        ReadingTestResponse saved = readingTestService.getTestForUser(testId, userId);
        assertEquals(ReadingTestStatus.SCORED, saved.getStatus());
        assertEquals(List.of(counted, uncounted), saved.getSelectedBookEntryIds());
        assertEquals(416, saved.getBookPlans().get(0).getPageCount());
        assertFalse(saved.getBookPlans().get(0).getIsPageCountEstimate());
        assertEquals(300, saved.getBookPlans().get(1).getPageCount());
        assertTrue(saved.getBookPlans().get(1).getIsPageCountEstimate());
        assertNotNull(saved.getBookPlans().get(0).getEstimatedDaysAtDailyReading());
        assertEquals(saved.getWordsPerMinute(), loadUser().getWordsPerMinute());
        assertEquals(45, loadUser().getDailyReadingMinutes());
    }

    @Test
    void completeAndDailyPlan_shouldWorkWithoutBooks() {
        String testId = readingTestService.startTest(userId).getId();

        readingTestService.completeTest(userId, testId, 75, null);
        readingTestService.applyDailyPlan(userId, testId, 45);

        ReadingTestResponse saved = readingTestService.getTestForUser(testId, userId);
        assertEquals(ReadingTestStatus.SCORED, saved.getStatus());
        assertTrue(saved.getBookPlans().isEmpty());
        assertEquals(saved.getWordsPerMinute(), loadUser().getWordsPerMinute());
        assertEquals(45, loadUser().getDailyReadingMinutes());
    }

    @Test
    void completeTest_shouldRollBackTheSpeedWhenSavingTheTestFails() {
        String testId = readingTestService.startTest(userId).getId();
        userService.saveWordsPerMinute(userId, 111.0);

        // The speed is saved first; this makes the later write of the test itself fail.
        jdbc.execute("ALTER TABLE reading_tests ADD CONSTRAINT reject_submitted CHECK (status <> 'SUBMITTED')");
        try {
            assertThrows(DataIntegrityViolationException.class,
                    () -> readingTestService.completeTest(userId, testId, 75, null));
        } finally {
            jdbc.execute("ALTER TABLE reading_tests DROP CONSTRAINT reject_submitted");
        }

        assertEquals(111.0, loadUser().getWordsPerMinute());
        assertEquals(ReadingTestStatus.IN_PROGRESS, readingTestService.getTestForUser(testId, userId).getStatus());
    }

    @Test
    void updatePageCount_shouldRequireOwnerAndExpectedValue() {
        String bookId = createBook("g-1", null).getId();
        String otherBookId = createBook("g-2", 200).getId();
        String otherUserId = register("other@example.com");

        assertEquals(0, bookEntryRepository.updatePageCount(bookId, otherUserId, null, 464));
        assertEquals(0, bookEntryRepository.updatePageCount(bookId, userId, 300, 464));
        assertNull(bookService.getBookForUser(bookId, userId).getPageCount());

        assertEquals(1, bookEntryRepository.updatePageCount(bookId, userId, null, 464));
        assertEquals(0, bookEntryRepository.updatePageCount(bookId, userId, null, 500));
        assertEquals(1, bookEntryRepository.updatePageCount(bookId, userId, 464, 465));
        assertEquals(465, bookService.getBookForUser(bookId, userId).getPageCount());
        assertEquals(200, bookService.getBookForUser(otherBookId, userId).getPageCount());
    }

    @Test
    void lookupPageCount_shouldKeepPageCountSavedMeanwhile() {
        String bookId = createBook("g-1", null).getId();
        when(googleBooksService.getPageCount("g-1")).thenAnswer(invocation -> {
            bookService.updateBook(bookId, userId, BookUpdateRequest.builder().pageCount(500).build());
            return 464;
        });

        assertEquals(500, bookService.lookupPageCount(bookId, userId).getPageCount());
        assertEquals(500, bookService.getBookForUser(bookId, userId).getPageCount());
    }

    @Test
    void createBook_shouldRejectBookAddedDuringTheLookup() {
        when(googleBooksService.getPageCount("g-1")).thenAnswer(invocation -> {
            createBook("g-1", 464);
            return 464;
        });

        CodedStatusException ex = assertThrows(CodedStatusException.class, () -> createBook("g-1", null));

        assertAlreadyOnShelf(ex);
        assertEquals(1, bookEntryRepository.countByUserId(userId));
    }

    @Test
    void createBook_shouldTurnTheUniqueIndexViolationIntoAConflict() {
        // The first insert is not committed yet, so the second passes every check and then waits
        // on the unique index until it is.
        CompletableFuture<BookResponse> second = transaction.execute(status -> {
            jdbc.update("INSERT INTO book_entries (id, user_id, google_book_id, title, shelf) "
                    + "VALUES ('first', ?, 'g-1', 'Title', 'reading')", userId);
            CompletableFuture<BookResponse> insert = CompletableFuture.supplyAsync(() -> createBook("g-1", 464));
            TestDatabase.awaitBlockedStatements(jdbc, 1);
            return insert;
        });

        CompletionException ex = assertThrows(CompletionException.class,
                () -> second.orTimeout(30, TimeUnit.SECONDS).join());

        assertAlreadyOnShelf(assertInstanceOf(CodedStatusException.class, ex.getCause()));
        assertEquals(1, bookEntryRepository.countByUserId(userId));
    }

    @Test
    void clearRating_shouldStoreNoRating() {
        String bookId = createBook("g-1", 416).getId();
        bookService.updateBook(bookId, userId, BookUpdateRequest.builder().rating(4).notes("Keep me").build());

        assertNull(bookService.clearRating(bookId, userId).getRating());

        BookResponse saved = bookService.getBookForUser(bookId, userId);
        assertNull(saved.getRating());
        assertEquals("Keep me", saved.getNotes());
        assertEquals(List.of("Author"), saved.getAuthors());
        assertEquals(0, bookService.getRatingSummary("g-1").getRatingCount());
    }

    @Test
    void overlappingEdits_shouldKeepEachOthersFields() {
        String bookId = createBook("g-1", 416).getId();
        bookService.updateBook(bookId, userId, BookUpdateRequest.builder()
                .rating(2).startedAt(LocalDate.of(2026, 1, 1)).build());
        bookService.scheduleBook(bookId, userId, new BookScheduleRequest(LocalDate.of(2026, 1, 1), null));

        // Each loads the book, then another request changes a different field before it is saved.
        overlap(bookId, "notes", "'Keep me'",
                () -> bookService.updateBook(bookId, userId, BookUpdateRequest.builder().shelf("finished").build()));
        overlap(bookId, "page_count", "500", () -> bookService.clearRating(bookId, userId));
        overlap(bookId, "rating", "5", () -> bookService.unscheduleBook(bookId, userId));

        BookResponse saved = bookService.getBookForUser(bookId, userId);
        assertEquals("finished", saved.getShelf());
        assertEquals("Keep me", saved.getNotes());
        assertEquals(500, saved.getPageCount());
        assertEquals(5, saved.getRating());
        assertNull(saved.getPlannedStart());
        assertEquals(LocalDate.of(2026, 1, 1), saved.getStartedAt());
        assertEquals(List.of("Author"), saved.getAuthors());
    }

    @Test
    void scheduleBook_shouldStoreBothDatesAsSentWhenOverlapping() {
        String bookId = createBook("g-1", 416).getId();
        LocalDate start = LocalDate.of(2026, 1, 1);
        LocalDate finish = LocalDate.of(2026, 1, 10);
        bookService.scheduleBook(bookId, userId, new BookScheduleRequest(start, LocalDate.of(2026, 1, 5)));

        // The start was already stored when this began, but another request moves it meanwhile.
        overlap(bookId, "planned_start", "'2026-02-01'",
                () -> bookService.scheduleBook(bookId, userId, new BookScheduleRequest(start, finish)));

        BookResponse saved = bookService.getBookForUser(bookId, userId);
        assertEquals(start, saved.getPlannedStart());
        assertEquals(finish, saved.getPlannedFinish());
    }

    @Test
    void unscheduleBook_shouldClearBothDatesWhenOverlapping() {
        String bookId = createBook("g-1", 416).getId();
        bookService.scheduleBook(bookId, userId, new BookScheduleRequest(null, LocalDate.of(2026, 1, 10)));

        // There was no start to clear when this began, but another request adds one meanwhile.
        overlap(bookId, "planned_start", "'2026-01-01'", () -> bookService.unscheduleBook(bookId, userId));

        BookResponse saved = bookService.getBookForUser(bookId, userId);
        assertNull(saved.getPlannedStart());
        assertNull(saved.getPlannedFinish());
    }

    @Test
    void updateBook_shouldStoreBothDatesAsSentWhenOverlapping() {
        String bookId = createBook("g-1", 416).getId();
        LocalDate start = LocalDate.of(2026, 1, 1);
        LocalDate finish = LocalDate.of(2026, 1, 10);
        bookService.updateBook(bookId, userId, BookUpdateRequest.builder().startedAt(start).build());

        overlap(bookId, "started_at", "'2026-01-05'", () -> bookService.updateBook(bookId, userId,
                BookUpdateRequest.builder().startedAt(start).finishedAt(finish).build()));

        BookResponse saved = bookService.getBookForUser(bookId, userId);
        assertEquals(start, saved.getStartedAt());
        assertEquals(finish, saved.getFinishedAt());
    }

    @Test
    void updateBook_shouldNotFinishBeforeAStartSavedMeanwhile() {
        String bookId = createBook("g-1", 416).getId();

        CompletionException ex = assertThrows(CompletionException.class,
                () -> overlap(bookId, "started_at", "'2026-02-01'", () -> bookService.updateBook(bookId, userId,
                        BookUpdateRequest.builder().finishedAt(LocalDate.of(2026, 1, 10)).build())));

        assertEquals("INVALID_DATE_RANGE", assertInstanceOf(CodedStatusException.class, ex.getCause()).getCode());
        BookResponse saved = bookService.getBookForUser(bookId, userId);
        assertEquals(LocalDate.of(2026, 2, 1), saved.getStartedAt());
        assertNull(saved.getFinishedAt());
    }

    @Test
    void getBooks_shouldNotMissOrRepeatBooksBetweenPages() {
        // Many books share a creation time or have none.
        jdbc.update("INSERT INTO book_entries (id, user_id, title, shelf, created_at) "
                + "SELECT md5(n::text), ?, 'Title', CASE WHEN n % 2 = 0 THEN 'reading' ELSE 'finished' END, "
                + "CASE WHEN n % 5 > 0 THEN DATE '2026-01-01' + n % 5 END FROM generate_series(1, 90) n", userId);
        String order = " ORDER BY created_at IS NULL, created_at, id";

        assertEquals(jdbc.queryForList("SELECT id FROM book_entries" + order, String.class),
                allPages(page -> bookService.getBooksForUser(userId, page, 20)));
        assertEquals(jdbc.queryForList("SELECT id FROM book_entries WHERE shelf = 'reading'" + order, String.class),
                allPages(page -> bookService.getBooksForUserByShelf(userId, "reading", page, 20)));
    }

    @Test
    void getBooks_shouldLoadTheAuthorsOfAPageInOneQuery() {
        jdbc.update("INSERT INTO book_entries (id, user_id, title, shelf) "
                + "SELECT 'book-' || n, ?, 'Title', 'reading' FROM generate_series(1, 150) n", userId);
        jdbc.update("INSERT INTO book_entry_authors (book_entry_id, idx, author) "
                + "SELECT id, idx, id || ' author ' || idx FROM book_entries, generate_series(0, 1) idx");
        Statistics statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        statistics.setStatisticsEnabled(true);
        try {
            for (Supplier<PagedResponse<BookResponse>> request : List.<Supplier<PagedResponse<BookResponse>>>of(
                    () -> bookService.getBooksForUser(userId, 0, 100),
                    () -> bookService.getBooksForUserByShelf(userId, "reading", 0, 100))) {
                statistics.clear();

                PagedResponse<BookResponse> page = request.get();

                // The user, the books, their number, and the authors.
                assertEquals(4, statistics.getPrepareStatementCount());
                assertEquals(100, page.getContent().size());
                assertEquals(150, page.getTotalElements());
                for (BookResponse book : page.getContent()) {
                    assertEquals(List.of(book.getId() + " author 0", book.getId() + " author 1"), book.getAuthors());
                }
            }
        } finally {
            statistics.setStatisticsEnabled(false);
        }
    }

    @Test
    void setReadingDates_shouldKeepOverlappingEditsOfOtherFields() {
        String bookId = createBook("g-1", 416).getId();

        overlap(bookId, "current_page", "120", () -> bookService.setReadingDates(bookId, userId,
                new BookReadingDatesRequest(LocalDate.of(2026, 1, 1), null)));

        BookResponse saved = bookService.getBookForUser(bookId, userId);
        assertEquals(120, saved.getCurrentPage());
        assertEquals(LocalDate.of(2026, 1, 1), saved.getStartedAt());
    }

    @Test
    void deleteAccount_shouldNotDeadlockWithCompletingATest() {
        String testId = readingTestService.startTest(userId).getId();

        // Holding the user row queues the completion first and the deletion second. The deletion
        // must not have locked the test by then, because the completion still has to write it.
        List<CompletableFuture<Void>> requests = transaction.execute(status -> {
            jdbc.queryForList("SELECT id FROM users WHERE id = ? FOR UPDATE", userId);
            CompletableFuture<Void> completion = CompletableFuture.runAsync(
                    () -> readingTestService.completeTest(userId, testId, 75, null), newThread());
            TestDatabase.awaitBlockedStatements(jdbc, 1);
            CompletableFuture<Void> deletion = CompletableFuture.runAsync(
                    () -> userService.deleteAccount(userId), newThread());
            TestDatabase.awaitBlockedStatements(jdbc, 2);
            return List.of(completion, deletion);
        });
        requests.forEach(request -> request.orTimeout(30, TimeUnit.SECONDS).join());

        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM users", Integer.class));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM reading_tests", Integer.class));
    }

    @Test
    void longestAcceptedValues_shouldFitTheirColumns() {
        String longest = "x".repeat(255);

        BookResponse saved = bookService.createBook(userId, BookCreateRequest.builder()
                .title("Title").shelf("reading").pageCount(1).googleBookId(longest).authors(List.of(longest)).build());

        assertEquals(longest, bookService.getBookForUser(saved.getId(), userId).getGoogleBookId());
        assertEquals(List.of(longest), bookService.getBookForUser(saved.getId(), userId).getAuthors());
    }

    @Test
    void updateBook_shouldRejectIsbnOfAnotherBookOnTheShelf() {
        String bookId = createBook("g-1", 416).getId();
        String otherId = createBook("g-2", 416).getId();
        bookService.updateBook(bookId, userId, BookUpdateRequest.builder().isbn("9780132350884").build());

        CodedStatusException ex = assertThrows(CodedStatusException.class, () -> bookService.updateBook(
                otherId, userId, BookUpdateRequest.builder().isbn("978-0132350884").notes("Lost").build()));

        assertAlreadyOnShelf(ex);
        assertNull(bookService.getBookForUser(otherId, userId).getNotes());
    }

    @Test
    void createBook_shouldStoreTheLongestAcceptedCoverUrl() {
        String url = "https://example.com/" + "x".repeat(2048 - 20);

        BookResponse saved = bookService.createBook(userId, BookCreateRequest.builder()
                .title("Title").shelf("reading").pageCount(1).coverImageUrl(url).build());

        assertEquals(url, bookService.getBookForUser(saved.getId(), userId).getCoverImageUrl());
    }

    @Test
    void register_shouldReportAnEmailTakenMeanwhile() {
        assertDuplicateEmailWhenTakenMeanwhile("taken@example.com", () -> register("taken@example.com"));
    }

    @Test
    void updateProfile_shouldReportAnEmailTakenMeanwhile() {
        assertDuplicateEmailWhenTakenMeanwhile("taken@example.com", () -> userService.updateProfile(userId,
                UserUpdateRequest.builder().email("taken@example.com").currentPassword(PASSWORD).build()));
        assertEquals("reader@example.com", loadUser().getEmail());
    }

    /**
     * Runs the action while another transaction has inserted the address but not committed yet.
     */
    private void assertDuplicateEmailWhenTakenMeanwhile(String email, Runnable action) {
        CompletableFuture<Void> second = transaction.execute(status -> {
            jdbc.update("INSERT INTO users (id, email, email_normalized) VALUES ('first', ?, ?)", email, email);
            CompletableFuture<Void> started = CompletableFuture.runAsync(action);
            TestDatabase.awaitBlockedStatements(jdbc, 1);
            return started;
        });

        CompletionException ex = assertThrows(CompletionException.class,
                () -> second.orTimeout(30, TimeUnit.SECONDS).join());
        assertInstanceOf(DuplicateEmailException.class, ex.getCause());
    }

    /**
     * Changes one column in an uncommitted transaction, so that the action reads the old row and
     * then waits to write it.
     */
    private void overlap(String bookId, String column, String value, Runnable action) {
        CompletableFuture<Void> edit = transaction.execute(status -> {
            jdbc.update("UPDATE book_entries SET " + column + " = " + value + " WHERE id = ?", bookId);
            CompletableFuture<Void> started = CompletableFuture.runAsync(action);
            TestDatabase.awaitBlockedStatements(jdbc, 1);
            return started;
        });
        edit.orTimeout(30, TimeUnit.SECONDS).join();
    }

    /**
     * Collects the ids on all pages. Rewrites some books after each page, which moves them in the
     * table and so changes the order Postgres returns them in by itself.
     */
    private List<String> allPages(IntFunction<PagedResponse<BookResponse>> request) {
        List<String> ids = new ArrayList<>();
        PagedResponse<BookResponse> page;
        int number = 0;
        do {
            page = request.apply(number++);
            page.getContent().forEach(book -> ids.add(book.getId()));
            jdbc.update("UPDATE book_entries SET notes = 'moved' WHERE id = ?", ids.get(0));
        } while (number < page.getTotalPages());
        return ids;
    }

    private Executor newThread() {
        return task -> new Thread(task).start();
    }

    private String register(String email) {
        authService.register(RegisterRequest.builder().email(email).password(PASSWORD).build());
        return userRepository.findByEmailNormalized(email).orElseThrow().getId();
    }

    private User loadUser() {
        return userRepository.findById(userId).orElseThrow();
    }

    private BookResponse createBook(String googleBookId, Integer pageCount) {
        return bookService.createBook(userId, BookCreateRequest.builder()
                .googleBookId(googleBookId)
                .title("Title")
                .authors(List.of("Author"))
                .shelf("reading")
                .pageCount(pageCount)
                .build());
    }

    private void inAnotherTransaction(Runnable action) {
        CompletableFuture.runAsync(action).orTimeout(30, TimeUnit.SECONDS).join();
    }

    private void assertAlreadyOnShelf(CodedStatusException ex) {
        assertEquals(409, ex.getStatusCode().value());
        assertEquals("BOOK_ALREADY_ON_SHELF", ex.getCode());
    }

    /**
     * Points the app at the test database, after checking that it is one and before Flyway runs.
     */
    static class TestDatabaseInitializer implements ApplicationContextInitializer<ConfigurableApplicationContext> {

        @Override
        public void initialize(ConfigurableApplicationContext context) {
            try (Connection ignored = TestDatabase.connect()) {
                TestPropertyValues.of(
                        "spring.datasource.url=" + TestDatabase.url(),
                        "spring.datasource.username=" + TestDatabase.username(),
                        "spring.datasource.password=" + TestDatabase.password(),
                        "jwt.secret=a-sufficiently-long-jwt-signing-secret-32+",
                        "app.cors.allowed-origins=https://shelflife.example.com"
                ).applyTo(context);
            } catch (SQLException ex) {
                throw new IllegalStateException("Could not connect to the test database as " + TestDatabase.username()
                        + ". Check TEST_DATABASE_URL, TEST_DATABASE_USERNAME and TEST_DATABASE_PASSWORD", ex);
            }
        }
    }
}
