package com.shelflife.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.shelflife.dto.BookImportResult;
import com.shelflife.dto.BookImportResult.Status;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.UserNotFoundException;
import com.shelflife.model.BookEntry;
import com.shelflife.model.User;
import com.shelflife.repository.BookEntryRepository;
import com.shelflife.repository.BookEntryRepository.BookIdentity;
import com.shelflife.repository.UserRepository;
import jakarta.validation.Validation;
import jakarta.validation.ValidatorFactory;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class BookImportServiceTest {

    private static ValidatorFactory validatorFactory;

    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Mock
    private BookEntryRepository bookEntryRepository;
    @Mock
    private UserRepository userRepository;
    @Mock
    private UserService userService;
    @Mock
    private GoogleBooksService googleBooksService;

    private final BookImportLimiter importLimiter = new BookImportLimiter(50, 60);

    private BookImportService importService;

    @BeforeAll
    static void createValidator() {
        validatorFactory = Validation.buildDefaultValidatorFactory();
    }

    @AfterAll
    static void closeValidator() {
        validatorFactory.close();
    }

    @BeforeEach
    void setUp() {
        BookService bookService = new BookService(bookEntryRepository, userService, googleBooksService,
                new PageCountLookupLimiter(1, 60));
        importService = new BookImportService(bookService, userService, userRepository, bookEntryRepository,
                objectMapper, validatorFactory.getValidator(),
                new TransactionTemplate(mock(PlatformTransactionManager.class)), importLimiter);
        lenient().when(userRepository.findByIdForUpdate("user-1")).thenReturn(Optional.of(new User()));
        lenient().when(bookEntryRepository.findIdentitiesByUserId("user-1")).thenReturn(List.of());
        lenient().when(bookEntryRepository.saveAllAndFlush(any())).thenAnswer(call -> call.getArgument(0));
    }

    @Test
    void importBooks_shouldStoreEveryFieldWithoutAskingGoogle() {
        BookImportResult result = importBooks("""
                {"title": "Effective Java", "authors": ["Joshua Bloch", " ", null], "isbn": "0-13-468599-7",
                 "shelf": "finished", "rating": 5, "notes": "Good", "pageCount": 416,
                 "startedAt": "2024-01-15", "finishedAt": "2024-03-22", "addedAt": "2023-12-01"}""").get(0);

        assertEquals(Status.CREATED, result.getStatus());
        assertNull(result.getMessage());
        assertEquals("user-1", result.getBook().getUserId());
        assertEquals("Effective Java", result.getBook().getTitle());
        assertEquals(List.of("Joshua Bloch"), result.getBook().getAuthors());
        assertEquals("0134685997", result.getBook().getIsbn());
        assertEquals("finished", result.getBook().getShelf());
        assertEquals(5, result.getBook().getRating());
        assertEquals("Good", result.getBook().getNotes());
        assertEquals(416, result.getBook().getPageCount());
        assertEquals(LocalDate.of(2024, 1, 15), result.getBook().getStartedAt());
        assertEquals(LocalDate.of(2024, 3, 22), result.getBook().getFinishedAt());
        assertEquals(LocalDateTime.of(2023, 12, 1, 0, 0), result.getBook().getCreatedAt());
        verifyNoInteractions(googleBooksService);
    }

    @Test
    void importBooks_shouldNotMakeUpMissingValues() {
        BookImportResult result = importBooks(book("A", "X", null)).get(0);

        assertNull(result.getBook().getStartedAt());
        assertNull(result.getBook().getFinishedAt());
        assertNull(result.getBook().getPlannedStart());
        assertNull(result.getBook().getPageCount());
        assertNull(result.getBook().getRating());
    }

    @Test
    void importBooks_shouldOnlyUseTheAddedDateWhenItIsNotInTheFuture() {
        LocalDate today = LocalDate.now();
        List<BookImportResult> results = importBooks(
                added("A", null), added("B", today.plusDays(2)), added("C", today), added("D", LocalDate.of(2020, 5, 1)),
                added("E", LocalDate.of(2020, 5, 1)));

        LocalDateTime now = LocalDateTime.now();
        for (BookImportResult result : results.subList(0, 2)) {
            LocalDateTime createdAt = result.getBook().getCreatedAt();
            assertTrue(createdAt.isAfter(now.minusMinutes(1)) && createdAt.isBefore(now.plusSeconds(1)));
        }
        assertEquals(today, results.get(2).getBook().getCreatedAt().toLocalDate());
        LocalDateTime first = results.get(3).getBook().getCreatedAt();
        LocalDateTime second = results.get(4).getBook().getCreatedAt();
        assertEquals(LocalDate.of(2020, 5, 1), first.toLocalDate());
        assertEquals(LocalDate.of(2020, 5, 1), second.toLocalDate());
        assertTrue(first.isBefore(second), "books added on the same day keep their order");
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "{\"shelf\": \"reading\"}                                           | Title is required",
            "{\"title\": \" \", \"shelf\": \"reading\"}                         | Title is required",
            "{\"title\": \"T\"}                                                 | Shelf is required",
            "{}                                                                 | Shelf is required. Title is required",
            "{\"title\": \"T\", \"shelf\": \"to-read\"}                         | Invalid shelf. Allowed values: reading, finished, want-to-read",
            "{\"title\": \"T\", \"shelf\": \"reading\", \"rating\": 0}          | Invalid rating. Must be between 1 and 5",
            "{\"title\": \"T\", \"shelf\": \"reading\", \"rating\": \"good\"}   | Invalid value for rating",
            "{\"title\": \"T\", \"shelf\": \"reading\", \"pageCount\": 50001}   | Invalid page count. Must be between 1 and 50000",
            "{\"title\": \"T\", \"shelf\": \"reading\", \"pageCount\": 9999999999} | Invalid value for pageCount",
            "{\"title\": \"T\", \"shelf\": \"reading\", \"startedAt\": \"2024/01/15\"} | Invalid value for startedAt",
            "{\"title\": \"T\", \"shelf\": \"reading\", \"addedAt\": \"soon\"}  | Invalid value for addedAt",
            "{\"title\": \"T\", \"shelf\": \"reading\", \"authors\": \"X\"}     | Invalid value for authors",
            "{\"title\": \"T\", \"shelf\": \"reading\", \"startedAt\": \"2024-01-02\", \"finishedAt\": \"2024-01-01\"} | The finish date must not be before the start date",
            "{\"title\": \"a\\u0000b\", \"shelf\": \"reading\"}              | Title must not contain NUL characters",
            "{\"title\": \"T\", \"shelf\": \"reading\", \"notes\": \"\\u0000\"} | Notes must not contain NUL characters",
            "{\"title\": \"T\", \"shelf\": \"reading\", \"authors\": [\"A\", \"\\u0000\"]} | Author name must not contain NUL characters",
            "{\"title\": \"T\", \"shelf\": \"reading\", \"startedAt\": \"-5000-01-01\"} | Dates must be between the years 1 and 9999",
            "{\"title\": \"T\", \"shelf\": \"reading\", \"finishedAt\": \"+999999999-12-31\"} | Dates must be between the years 1 and 9999",
            "{\"title\": \"T\", \"shelf\": \"reading\", \"addedAt\": \"0000-12-31\"} | Dates must be between the years 1 and 9999",
            "null                                                               | Not a book",
            "\"T\"                                                              | Not a book",
            "[]                                                                 | Not a book"
    })
    void importBooks_shouldReportAnInvalidBookAndSaveTheOthers(String invalid, String message) {
        List<BookImportResult> results = importBooks(book("A", "X", null), invalid, book("B", "X", null));

        assertEquals(List.of(Status.CREATED, Status.INVALID, Status.CREATED), statuses(results));
        assertEquals(message, results.get(1).getMessage());
        assertNull(results.get(1).getBook());
        assertEquals(List.of(0, 1, 2), results.stream().map(BookImportResult::getIndex).toList());
        // The database never saw the invalid book, so there was nothing to try again.
        verify(bookEntryRepository, times(1)).findIdentitiesByUserId("user-1");
    }

    @Test
    void importBooks_shouldLimitTheNumberOfAuthors() {
        String author = "\"X\"";
        List<BookImportResult> results = importBooks(
                "{\"title\": \"A\", \"shelf\": \"reading\", \"authors\": [" + author + (", " + author).repeat(49) + "]}",
                "{\"title\": \"B\", \"shelf\": \"reading\", \"authors\": [" + author + (", " + author).repeat(50) + "]}");

        assertEquals(List.of(Status.CREATED, Status.INVALID), statuses(results));
        assertEquals("A book must not have more than 50 authors", results.get(1).getMessage());
    }

    @Test
    void importBooks_shouldNotTouchTheDatabaseWhileAnotherImportRuns() {
        CodedStatusException ex = importLimiter.run("user-1", () ->
                assertThrows(CodedStatusException.class, () -> importBooks(book("A", "X", null))));

        assertEquals("IMPORT_IN_PROGRESS", ex.getCode());
        verifyNoInteractions(userService, userRepository, bookEntryRepository);
    }

    @Test
    void importBooks_shouldApplyTheLengthLimitsOfASingleBook() {
        List<BookImportResult> results = importBooks(
                book("x".repeat(501), "X", null), book("A", "x".repeat(256), null), book("x".repeat(500), "X", null));

        assertEquals(List.of(Status.INVALID, Status.INVALID, Status.CREATED), statuses(results));
        assertEquals("Title must not exceed 500 characters", results.get(0).getMessage());
        assertEquals("Author name must not exceed 255 characters", results.get(1).getMessage());
    }

    @Test
    void importBooks_shouldStoreABookWithAnInvalidIsbnWithoutIt() {
        for (String isbn : List.of("=\\\"0134685997\\\"", "123", "")) {
            BookImportResult result = importBooks(book("A", "X", isbn)).get(0);

            assertEquals(Status.CREATED, result.getStatus());
            assertNull(result.getBook().getIsbn());
        }
    }

    @Test
    void importBooks_shouldCompareWithTheLibrary() {
        List<BookIdentity> library = List.of(
                identity("0134685997", "Effective Java", "Joshua Bloch"),
                identity("9780132350884", "Clean Code", "Robert C. Martin"),
                identity(null, " The   Hobbit ", "J.R.R. TOLKIEN"),
                identity(null, "Beowulf", null));
        when(bookEntryRepository.findIdentitiesByUserId("user-1")).thenReturn(library);

        List<BookImportResult> results = importBooks(
                book("Other title", "X", "978-0-13-468599-1"),
                book("Other title", "X", "0132350882"),
                book("the hobbit", "J.R.R.  Tolkien ", null),
                book("The Hobbit", "J.R.R. Tolkien", "9780261103344"),
                book("effective\u00a0java", "joshua bloch", null),
                "{\"title\": \"Beowulf\", \"shelf\": \"reading\", \"authors\": []}",
                // Not duplicates: another edition, and the same title by someone else.
                book("Effective Java", "Joshua Bloch", "9780201310054"),
                book("The Hobbit", "Someone Else", null),
                book("Beowulf", "Seamus Heaney", null));

        Status duplicate = Status.DUPLICATE;
        Status created = Status.CREATED;
        assertEquals(List.of(duplicate, duplicate, duplicate, duplicate, duplicate, duplicate,
                created, created, created), statuses(results));
        assertNull(results.get(0).getBook());
        assertNull(results.get(0).getMessage());
        verify(bookEntryRepository, times(1)).findIdentitiesByUserId("user-1");
    }

    @Test
    void importBooks_shouldCompareWithEarlierBooksInTheRequest() {
        List<BookImportResult> results = importBooks(
                book("A", "X", "0134685997"), book("B", "X", "9780134685991"),
                book("a ", "x", null), book("C", "X", null), book("C", "X", "9780132350884"));

        assertEquals(List.of(Status.CREATED, Status.DUPLICATE, Status.DUPLICATE, Status.CREATED, Status.DUPLICATE),
                statuses(results));
    }

    @Test
    void importBooks_shouldOnlyLeaveOutBooksTheDatabaseRefuses() {
        when(bookEntryRepository.saveAllAndFlush(any())).thenAnswer(call -> {
            List<BookEntry> entries = call.getArgument(0);
            for (BookEntry entry : entries) {
                if (entry.getTitle().equals("taken")) {
                    throw new DataIntegrityViolationException("duplicate key", new SQLException("duplicate", "23505"));
                }
                if (entry.getTitle().equals("bad")) {
                    throw new DataIntegrityViolationException("bad value", new SQLException("bad value", "22021"));
                }
            }
            return entries;
        });
        List<String> titles = new ArrayList<>(IntStream.range(0, 20).mapToObj(i -> "Book " + i).toList());
        titles.set(3, "taken");
        titles.set(17, "bad");

        List<BookImportResult> results = importBooks(
                titles.stream().map(title -> book(title, "X", null)).toArray(String[]::new));

        for (int i = 0; i < titles.size(); i++) {
            assertEquals(i, results.get(i).getIndex());
            assertEquals(i == 3 ? Status.DUPLICATE : i == 17 ? Status.INVALID : Status.CREATED,
                    results.get(i).getStatus());
        }
        assertNull(results.get(3).getMessage());
        assertNotNull(results.get(17).getMessage());
        assertFalse(results.get(17).getMessage().contains("bad value"));
    }

    @Test
    void importBooks_shouldRejectUnknownUsers() {
        doThrow(new UserNotFoundException("gone")).when(userService).assertUserExists("gone");

        assertThrows(UserNotFoundException.class, () -> importService.importBooks("gone", List.of()));
    }

    private List<BookImportResult> importBooks(String... books) {
        List<JsonNode> json = new ArrayList<>();
        for (String book : books) {
            try {
                json.add(objectMapper.readTree(book));
            } catch (JsonProcessingException ex) {
                throw new IllegalArgumentException(book, ex);
            }
        }
        return importService.importBooks("user-1", json).getResults();
    }

    private static List<Status> statuses(List<BookImportResult> results) {
        return results.stream().map(BookImportResult::getStatus).toList();
    }

    private static String book(String title, String author, String isbn) {
        return "{\"title\": \"" + title + "\", \"authors\": [\"" + author + "\"], \"shelf\": \"reading\""
                + (isbn == null ? "" : ", \"isbn\": \"" + isbn + "\"") + "}";
    }

    private static String added(String title, LocalDate addedAt) {
        return "{\"title\": \"" + title + "\", \"shelf\": \"reading\""
                + (addedAt == null ? "" : ", \"addedAt\": \"" + addedAt + "\"") + "}";
    }

    private static BookIdentity identity(String isbn, String title, String firstAuthor) {
        return new BookIdentity() {
            @Override
            public String getIsbn() {
                return isbn;
            }

            @Override
            public String getTitle() {
                return title;
            }

            @Override
            public String getFirstAuthor() {
                return firstAuthor;
            }
        };
    }
}
