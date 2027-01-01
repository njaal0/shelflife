package com.shelflife.service;

import com.shelflife.dto.BookCreateRequest;
import com.shelflife.dto.BookReadingDatesRequest;
import com.shelflife.dto.BookResponse;
import com.shelflife.dto.BookScheduleRequest;
import com.shelflife.dto.BookUpdateRequest;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.model.BookEntry;
import com.shelflife.repository.BookEntryRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.function.Executable;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.sql.SQLException;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class BookServiceTest {

    @Mock
    private BookEntryRepository bookEntryRepository;

        @Mock
        private UserService userService;

    @Mock
    private GoogleBooksService googleBooksService;

    @Mock
    private PageCountLookupLimiter pageCountLookupLimiter;

    @InjectMocks
    private BookService bookService;

    @Test
    void createBook_shouldCreateBookEntry() {
        BookCreateRequest request = BookCreateRequest.builder()
                .googleBookId("book-1")
                                .isbn("978-0134685991")
                .title("Test Book")
                .shelf("reading")
                .rating(4)
                .build();

        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        BookResponse created = bookService.createBook("user-123", request);

        assertEquals("user-123", created.getUserId());
        assertEquals("book-1", created.getGoogleBookId());
        assertEquals("9780134685991", created.getIsbn());
        assertEquals("reading", created.getShelf());
        assertNotNull(created.getCreatedAt());
        verify(userService).assertUserExists("user-123");
    }

    @Test
    void updateBook_shouldUpdateIsbnWhenProvided() {
        BookEntry existing = BookEntry.builder()
                .id("book-9")
                .userId("user-123")
                .isbn("9780321356680")
                .shelf("reading")
                .build();

        BookUpdateRequest request = BookUpdateRequest.builder()
                .isbn("978-0132350884")
                .build();

        when(bookEntryRepository.findByIdAndUserIdForUpdate("book-9", "user-123")).thenReturn(Optional.of(existing));
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        BookResponse updated = bookService.updateBook("book-9", "user-123", request);

        assertEquals("9780132350884", updated.getIsbn());
        verify(userService).assertUserExists("user-123");
    }

    @Test
    void createBook_shouldRejectInvalidIsbn() {
        BookCreateRequest request = BookCreateRequest.builder()
                .title("Bad isbn")
                .shelf("reading")
                .isbn("invalid")
                .build();

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> bookService.createBook("user-123", request));

        assertEquals(400, ex.getStatusCode().value());
        assertEquals("Invalid isbn format. Use ISBN-10 or ISBN-13.", ex.getReason());
        verify(userService).assertUserExists("user-123");
    }

    @Test
    void updateBook_shouldClearIsbnWhenBlank() {
        BookEntry existing = BookEntry.builder()
                .id("book-10")
                .userId("user-123")
                .isbn("9780132350884")
                .shelf("reading")
                .build();

        BookUpdateRequest request = BookUpdateRequest.builder()
                .isbn("   ")
                .build();

        when(bookEntryRepository.findByIdAndUserIdForUpdate("book-10", "user-123")).thenReturn(Optional.of(existing));
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        BookResponse updated = bookService.updateBook("book-10", "user-123", request);

        assertNull(updated.getIsbn());
        verify(userService).assertUserExists("user-123");
    }

    @Test
    void getBookForUser_shouldThrowWhenMissing() {
        when(bookEntryRepository.findByIdAndUserId("missing", "user-123")).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> bookService.getBookForUser("missing", "user-123"));

        assertEquals(404, ex.getStatusCode().value());
        verify(userService).assertUserExists("user-123");
    }

        @Test
        void getBookForUser_shouldNotExposeBookOwnedByAnotherUser() {
                when(bookEntryRepository.findByIdAndUserId("book-1", "other-user")).thenReturn(Optional.empty());

                ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                                () -> bookService.getBookForUser("book-1", "other-user"));

                assertEquals(404, ex.getStatusCode().value());
                verify(userService).assertUserExists("other-user");
                verify(bookEntryRepository).findByIdAndUserId("book-1", "other-user");
        }

    @Test
    void createBook_shouldValidateShelf() {
        BookCreateRequest request = BookCreateRequest.builder()
                .title("Bad shelf")
                .shelf("invalid")
                .build();

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> bookService.createBook("user-123", request));

        assertEquals(400, ex.getStatusCode().value());
        assertTrue(ex.getReason().contains("Invalid shelf"));
        verify(userService).assertUserExists("user-123");
    }

    @Test
    void createBook_shouldAcceptMaxRating() {
        BookCreateRequest request = BookCreateRequest.builder()
                .googleBookId("book-2")
                .title("Dice Book")
                .shelf("finished")
                .rating(5)
                .build();

        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        BookResponse created = bookService.createBook("user-123", request);
        assertEquals(5, created.getRating());
        verify(userService).assertUserExists("user-123");
    }

    @Test
    void createBook_shouldRejectRatingAboveFive() {
        BookCreateRequest request = BookCreateRequest.builder()
                .title("Over rated")
                .shelf("finished")
                .rating(6)
                .build();

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> bookService.createBook("user-123", request));

        assertEquals(400, ex.getStatusCode().value());
        assertTrue(ex.getReason().contains("Invalid rating. Must be between 1 and 5"));
        verify(userService).assertUserExists("user-123");
    }

    @Test
    void deleteBook_shouldDeleteBookForUser() {
        BookEntry existing = BookEntry.builder()
                .id("book-1")
                .userId("user-123")
                .build();

        when(bookEntryRepository.findByIdAndUserId("book-1", "user-123")).thenReturn(Optional.of(existing));

        bookService.deleteBook("book-1", "user-123");

        verify(userService).assertUserExists("user-123");
        verify(bookEntryRepository).delete(existing);
    }

    @Test
    void unscheduleBook_shouldClearOnlyThePlannedDates() {
        BookEntry existing = BookEntry.builder()
                .id("book-1")
                .userId("user-123")
                .title("Scheduled Book")
                .plannedStart(LocalDate.of(2026, 1, 1))
                .plannedFinish(LocalDate.of(2026, 1, 10))
                .startedAt(LocalDate.of(2026, 1, 2))
                .finishedAt(LocalDate.of(2026, 1, 9))
                .build();

        when(bookEntryRepository.findByIdAndUserIdForUpdate("book-1", "user-123")).thenReturn(Optional.of(existing));
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        BookResponse result = bookService.unscheduleBook("book-1", "user-123");

        assertNull(result.getPlannedStart());
        assertNull(result.getPlannedFinish());
        assertEquals(LocalDate.of(2026, 1, 2), result.getStartedAt());
        assertEquals(LocalDate.of(2026, 1, 9), result.getFinishedAt());
        verify(userService).assertUserExists("user-123");
    }

    @Test
    void unscheduleBook_shouldThrowWhenMissing() {
        when(bookEntryRepository.findByIdAndUserIdForUpdate("missing", "user-123")).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> bookService.unscheduleBook("missing", "user-123"));

        assertEquals(404, ex.getStatusCode().value());
    }

    @Test
    void createBook_shouldRejectDuplicateByIsbn() {
        BookCreateRequest request = BookCreateRequest.builder()
                .title("Duplicate Book")
                .shelf("reading")
                .isbn("9780134685991")
                .googleBookId("book-1")
                .build();

        when(bookEntryRepository.existsByUserIdAndIsbn("user-123", "9780134685991")).thenReturn(true);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> bookService.createBook("user-123", request));

        assertEquals(409, ex.getStatusCode().value());
        assertEquals("Book is already on your shelf", ex.getReason());
        verify(userService).assertUserExists("user-123");
    }

    @Test
    void createBook_shouldRejectTheOtherFormOfAnIsbnOnTheShelf() {
        BookCreateRequest request = BookCreateRequest.builder()
                .title("Duplicate Book").shelf("reading").isbn("9780134685991").build();
        when(bookEntryRepository.existsByUserIdAndIsbn("user-123", "9780134685991")).thenReturn(false);
        when(bookEntryRepository.existsByUserIdAndIsbn("user-123", "0134685997")).thenReturn(true);

        CodedStatusException ex = assertThrows(CodedStatusException.class,
                () -> bookService.createBook("user-123", request));

        assertEquals("BOOK_ALREADY_ON_SHELF", ex.getCode());
    }

    @Test
    void createBook_shouldRejectDuplicateByGoogleBookId() {
        BookCreateRequest request = BookCreateRequest.builder()
                .title("Duplicate Book")
                .shelf("reading")
                .googleBookId("book-1")
                .build();

        when(bookEntryRepository.existsByUserIdAndGoogleBookId("user-123", "book-1")).thenReturn(true);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> bookService.createBook("user-123", request));

        assertEquals(409, ex.getStatusCode().value());
        assertEquals("Book is already on your shelf", ex.getReason());
        verify(userService).assertUserExists("user-123");
    }

    @Test
    void getRatingSummary_shouldAverageAcrossAllUsers() {
        when(bookEntryRepository.findByGoogleBookIdAndRatingIsNotNull("book-1")).thenReturn(List.of(
                BookEntry.builder().id("e1").userId("user-a").googleBookId("book-1").rating(5).build(),
                BookEntry.builder().id("e2").userId("user-b").googleBookId("book-1").rating(4).build(),
                BookEntry.builder().id("e3").userId("user-c").googleBookId("book-1").rating(4).build()
        ));

        var summary = bookService.getRatingSummary("book-1");

        assertEquals("book-1", summary.getGoogleBookId());
        assertEquals(4.3, summary.getAverageRating());
        assertEquals(3, summary.getRatingCount());
        assertEquals(0L, summary.getDistribution().get(1));
        assertEquals(0L, summary.getDistribution().get(2));
        assertEquals(0L, summary.getDistribution().get(3));
        assertEquals(2L, summary.getDistribution().get(4));
        assertEquals(1L, summary.getDistribution().get(5));
    }

    @Test
    void getRatingSummary_shouldReturnNullAverageWhenNobodyHasRatedIt() {
        when(bookEntryRepository.findByGoogleBookIdAndRatingIsNotNull("book-2")).thenReturn(List.of());

        var summary = bookService.getRatingSummary("book-2");

        assertNull(summary.getAverageRating());
        assertEquals(0, summary.getRatingCount());
        assertEquals(5, summary.getDistribution().size());
        summary.getDistribution().values().forEach(count -> assertEquals(0L, count));
    }

    @Test
    void getRatingSummary_shouldRejectBlankGoogleBookId() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> bookService.getRatingSummary("  "));

        assertEquals(400, ex.getStatusCode().value());
    }

    @Test
    void createBook_shouldUseProvidedPageCountWithoutLookup() {
        BookCreateRequest request = BookCreateRequest.builder()
                .googleBookId("g-1").title("Test Book").shelf("reading").pageCount(416).build();
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        BookResponse created = bookService.createBook("user-123", request);

        assertEquals(416, created.getPageCount());
        verifyNoInteractions(googleBooksService);
    }

    @Test
    void createBook_shouldLookUpPageCountWhenOmitted() {
        BookCreateRequest request = BookCreateRequest.builder()
                .googleBookId("g-1").title("Test Book").shelf("reading").build();
        when(pageCountLookupLimiter.tryCountLookup("user-123")).thenReturn(true);
        when(googleBooksService.getPageCount("g-1")).thenReturn(464);
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        BookResponse created = bookService.createBook("user-123", request);

        assertEquals(464, created.getPageCount());
    }

    @Test
    void createBook_shouldSaveWithoutPageCountWhenLookupFindsNothing() {
        BookCreateRequest request = BookCreateRequest.builder()
                .googleBookId("g-1").title("Test Book").shelf("reading").build();
        when(pageCountLookupLimiter.tryCountLookup("user-123")).thenReturn(true);
        when(googleBooksService.getPageCount("g-1")).thenReturn(null);
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        BookResponse created = bookService.createBook("user-123", request);

        assertNull(created.getPageCount());
    }

    @Test
    void createBook_shouldSaveWithoutPageCountPastTheLookupLimit() {
        BookCreateRequest request = BookCreateRequest.builder()
                .googleBookId("g-1").title("Test Book").shelf("reading").build();
        when(pageCountLookupLimiter.tryCountLookup("user-123")).thenReturn(false);
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        BookResponse created = bookService.createBook("user-123", request);

        assertNull(created.getPageCount());
        verifyNoInteractions(googleBooksService);
    }

    @Test
    void updateBook_shouldUpdatePageCountOnlyWhenProvided() {
        BookEntry existing = BookEntry.builder()
                .id("book-1").userId("user-123").shelf("reading").pageCount(300).build();
        when(bookEntryRepository.findByIdAndUserIdForUpdate("book-1", "user-123")).thenReturn(Optional.of(existing));
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        BookResponse unchanged = bookService.updateBook("book-1", "user-123",
                BookUpdateRequest.builder().shelf("finished").build());
        assertEquals(300, unchanged.getPageCount());

        BookResponse updated = bookService.updateBook("book-1", "user-123",
                BookUpdateRequest.builder().pageCount(512).build());
        assertEquals(512, updated.getPageCount());
    }

    @Test
    void lookupPageCount_shouldStoreFoundPageCount() {
        BookEntry before = BookEntry.builder().id("book-1").userId("user-123").googleBookId("g-1").build();
        BookEntry after = BookEntry.builder().id("book-1").userId("user-123").googleBookId("g-1").pageCount(464).build();
        when(bookEntryRepository.findByIdAndUserId("book-1", "user-123"))
                .thenReturn(Optional.of(before), Optional.of(after));
        when(googleBooksService.getPageCount("g-1")).thenReturn(464);

        BookResponse response = bookService.lookupPageCount("book-1", "user-123");

        assertEquals(464, response.getPageCount());
        verify(bookEntryRepository).updatePageCount("book-1", "user-123", null, 464);
    }

    @Test
    void lookupPageCount_shouldKeepExistingPageCountWhenNothingFound() {
        BookEntry existing = BookEntry.builder()
                .id("book-1").userId("user-123").googleBookId("g-1").pageCount(300).build();
        when(bookEntryRepository.findByIdAndUserId("book-1", "user-123")).thenReturn(Optional.of(existing));
        when(googleBooksService.getPageCount("g-1")).thenReturn(null);

        BookResponse response = bookService.lookupPageCount("book-1", "user-123");

        assertEquals(300, response.getPageCount());
        verify(bookEntryRepository, never()).updatePageCount(any(), any(), any(), any());
    }

    @Test
    void lookupPageCount_shouldNotAskGoogleWhenTheUserReachedTheLimit() {
        when(bookEntryRepository.findByIdAndUserId("book-1", "user-123")).thenReturn(Optional.of(
                BookEntry.builder().id("book-1").userId("user-123").googleBookId("g-1").build()));
        doThrow(new CodedStatusException(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED", "Too many"))
                .when(pageCountLookupLimiter).countLookup("user-123");

        CodedStatusException ex = assertThrows(CodedStatusException.class,
                () -> bookService.lookupPageCount("book-1", "user-123"));

        assertEquals(429, ex.getStatusCode().value());
        verifyNoInteractions(googleBooksService);
    }

    @Test
    void lookupPageCount_shouldNotCountBooksThatCannotBeLookedUp() {
        when(bookEntryRepository.findByIdAndUserId("book-1", "user-123")).thenReturn(Optional.of(
                BookEntry.builder().id("book-1").userId("user-123").pageCount(300).build()));

        assertEquals(300, bookService.lookupPageCount("book-1", "user-123").getPageCount());

        verifyNoInteractions(pageCountLookupLimiter, googleBooksService);
    }

    @Test
    void lookupPageCount_shouldThrowWhenMissing() {
        when(bookEntryRepository.findByIdAndUserId("missing", "user-123")).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> bookService.lookupPageCount("missing", "user-123"));

        assertEquals(404, ex.getStatusCode().value());
        verifyNoInteractions(googleBooksService);
    }

    @Test
    void createBook_shouldNotLookUpPageCountForDuplicateBook() {
        BookCreateRequest request = BookCreateRequest.builder()
                .googleBookId("g-1").title("Test Book").shelf("reading").build();
        when(bookEntryRepository.existsByUserIdAndGoogleBookId("user-123", "g-1")).thenReturn(true);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> bookService.createBook("user-123", request));

        assertEquals(409, ex.getStatusCode().value());
        verifyNoInteractions(googleBooksService);
    }

    @Test
    void createBook_shouldRejectBookAddedDuringThePageCountLookup() {
        BookCreateRequest request = BookCreateRequest.builder()
                .googleBookId("g-1").title("Test Book").shelf("reading").build();
        when(pageCountLookupLimiter.tryCountLookup("user-123")).thenReturn(true);
        when(bookEntryRepository.existsByUserIdAndGoogleBookId("user-123", "g-1")).thenReturn(false, true);

        CodedStatusException ex = assertThrows(CodedStatusException.class,
                () -> bookService.createBook("user-123", request));

        assertEquals(409, ex.getStatusCode().value());
        assertEquals("BOOK_ALREADY_ON_SHELF", ex.getCode());
        verify(bookEntryRepository, never()).save(any());
    }

    @Test
    void createBook_shouldReportUniqueViolationAsDuplicate() {
        BookCreateRequest request = BookCreateRequest.builder()
                .googleBookId("g-1").title("Test Book").shelf("reading").build();
        when(bookEntryRepository.save(any(BookEntry.class))).thenThrow(
                new DataIntegrityViolationException("duplicate key", new SQLException("duplicate key", "23505")));

        CodedStatusException ex = assertThrows(CodedStatusException.class,
                () -> bookService.createBook("user-123", request));

        assertEquals(409, ex.getStatusCode().value());
        assertEquals("BOOK_ALREADY_ON_SHELF", ex.getCode());
    }

    @Test
    void createBook_shouldNotReportOtherViolationsAsDuplicate() {
        BookCreateRequest request = BookCreateRequest.builder()
                .title("Test Book").shelf("reading").build();
        when(bookEntryRepository.save(any(BookEntry.class))).thenThrow(
                new DataIntegrityViolationException("too long", new SQLException("value too long", "22001")));

        assertThrows(DataIntegrityViolationException.class, () -> bookService.createBook("user-123", request));
    }

    @Test
    void updateBook_shouldReportUniqueViolationAsDuplicate() {
        BookEntry existing = BookEntry.builder().id("book-1").userId("user-123").shelf("reading").build();
        when(bookEntryRepository.findByIdAndUserIdForUpdate("book-1", "user-123")).thenReturn(Optional.of(existing));
        doThrow(new DataIntegrityViolationException("duplicate key", new SQLException("duplicate key", "23505")))
                .when(bookEntryRepository).flush();

        CodedStatusException ex = assertThrows(CodedStatusException.class, () -> bookService.updateBook(
                "book-1", "user-123", BookUpdateRequest.builder().isbn("9780132350884").build()));

        assertEquals(409, ex.getStatusCode().value());
        assertEquals("BOOK_ALREADY_ON_SHELF", ex.getCode());
    }

    @Test
    void clearRating_shouldRemoveOnlyTheRating() {
        BookEntry existing = BookEntry.builder()
                .id("book-1").userId("user-123").shelf("finished").rating(4).notes("Keep me").build();
        when(bookEntryRepository.findByIdAndUserId("book-1", "user-123")).thenReturn(Optional.of(existing));
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        BookResponse result = bookService.clearRating("book-1", "user-123");

        assertNull(result.getRating());
        assertEquals("Keep me", result.getNotes());
        verify(userService).assertUserExists("user-123");
    }

    @Test
    void clearRating_shouldThrowWhenMissing() {
        when(bookEntryRepository.findByIdAndUserId("missing", "user-123")).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> bookService.clearRating("missing", "user-123"));

        assertEquals(404, ex.getStatusCode().value());
    }

    @Test
    void scheduleBook_shouldReplaceOnlyThePlannedDates() {
        BookEntry existing = datedBook();
        when(bookEntryRepository.findByIdAndUserIdForUpdate("book-1", "user-123")).thenReturn(Optional.of(existing));
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        BookResponse result = bookService.scheduleBook("book-1", "user-123",
                new BookScheduleRequest(LocalDate.of(2026, 3, 1), null));

        assertEquals(LocalDate.of(2026, 3, 1), result.getPlannedStart());
        assertNull(result.getPlannedFinish());
        assertEquals(LocalDate.of(2026, 1, 2), result.getStartedAt());
        assertEquals(LocalDate.of(2026, 1, 9), result.getFinishedAt());
        verify(userService).assertUserExists("user-123");
    }

    @Test
    void setReadingDates_shouldReplaceOnlyTheActualDates() {
        BookEntry existing = datedBook();
        when(bookEntryRepository.findByIdAndUserIdForUpdate("book-1", "user-123")).thenReturn(Optional.of(existing));
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        BookResponse result = bookService.setReadingDates("book-1", "user-123",
                new BookReadingDatesRequest(null, LocalDate.of(2026, 3, 1)));

        assertNull(result.getStartedAt());
        assertEquals(LocalDate.of(2026, 3, 1), result.getFinishedAt());
        assertEquals(LocalDate.of(2026, 1, 1), result.getPlannedStart());
        assertEquals(LocalDate.of(2026, 1, 10), result.getPlannedFinish());
        verify(userService).assertUserExists("user-123");
    }

    @Test
    void dateEndpoints_shouldRejectFinishBeforeStartButAllowTheSameDay() {
        LocalDate day = LocalDate.of(2026, 3, 2);
        BookEntry existing = datedBook();
        when(bookEntryRepository.findByIdAndUserIdForUpdate("book-1", "user-123")).thenReturn(Optional.of(existing));
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        assertInvalidDateRange(() -> bookService.scheduleBook("book-1", "user-123",
                new BookScheduleRequest(day, day.minusDays(1))));
        assertInvalidDateRange(() -> bookService.setReadingDates("book-1", "user-123",
                new BookReadingDatesRequest(day, day.minusDays(1))));
        assertEquals(datedBook(), existing);

        assertEquals(day, bookService.scheduleBook("book-1", "user-123",
                new BookScheduleRequest(day, day)).getPlannedFinish());
        assertEquals(day, bookService.setReadingDates("book-1", "user-123",
                new BookReadingDatesRequest(day, day)).getFinishedAt());
    }

    @Test
    void dateEndpoints_shouldThrowWhenMissing() {
        when(bookEntryRepository.findByIdAndUserIdForUpdate("missing", "user-123")).thenReturn(Optional.empty());

        assertEquals(404, assertThrows(ResponseStatusException.class, () -> bookService.scheduleBook(
                "missing", "user-123", new BookScheduleRequest())).getStatusCode().value());
        assertEquals(404, assertThrows(ResponseStatusException.class, () -> bookService.setReadingDates(
                "missing", "user-123", new BookReadingDatesRequest())).getStatusCode().value());
    }

    @Test
    void createBook_shouldRejectFinishBeforeStart() {
        assertInvalidDateRange(() -> bookService.createBook("user-123", BookCreateRequest.builder()
                .title("Test Book").shelf("finished")
                .startedAt(LocalDate.of(2026, 1, 2)).finishedAt(LocalDate.of(2026, 1, 1)).build()));

        verify(bookEntryRepository, never()).save(any());
        verifyNoInteractions(googleBooksService);
    }

    @Test
    void updateBook_shouldCheckTheResultingDates() {
        when(bookEntryRepository.findByIdAndUserIdForUpdate("book-1", "user-123"))
                .thenAnswer(invocation -> Optional.of(datedBook()));

        // Each is fine by itself, but not with the other date already stored.
        assertInvalidDateRange(() -> bookService.updateBook("book-1", "user-123",
                BookUpdateRequest.builder().startedAt(LocalDate.of(2026, 1, 10)).build()));
        assertInvalidDateRange(() -> bookService.updateBook("book-1", "user-123",
                BookUpdateRequest.builder().finishedAt(LocalDate.of(2026, 1, 1)).build()));
        verify(bookEntryRepository, never()).save(any());
    }

    @Test
    void updateBook_shouldNotFailOnStoredValuesThatTheRequestLeavesAlone() {
        BookEntry existing = BookEntry.builder().id("book-1").userId("user-123")
                .startedAt(LocalDate.of(2026, 1, 2)).finishedAt(LocalDate.of(2026, 1, 1))
                .pageCount(100).currentPage(150).build();
        when(bookEntryRepository.findByIdAndUserIdForUpdate("book-1", "user-123")).thenReturn(Optional.of(existing));
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        assertEquals(4, bookService.updateBook("book-1", "user-123",
                BookUpdateRequest.builder().rating(4).build()).getRating());
    }

    @Test
    void updateBook_shouldCheckTheCurrentPageAgainstTheResultingPageCount() {
        when(bookEntryRepository.findByIdAndUserIdForUpdate("book-1", "user-123")).thenAnswer(invocation -> Optional.of(
                BookEntry.builder().id("book-1").userId("user-123").pageCount(300).currentPage(100).build()));
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        assertEquals(300, updateProgress(300, null).getCurrentPage());
        assertEquals(0, updateProgress(0, null).getCurrentPage());
        assertEquals(400, updateProgress(400, 400).getCurrentPage());
        assertInvalidCurrentPage(301, null);
        assertInvalidCurrentPage(250, 200);

        // Lowering only the page count is allowed, and the current page stays.
        BookResponse lowered = updateProgress(null, 50);
        assertEquals(50, lowered.getPageCount());
        assertEquals(100, lowered.getCurrentPage());
    }

    @Test
    void updateBook_shouldAcceptAnyCurrentPageWithoutAPageCount() {
        when(bookEntryRepository.findByIdAndUserIdForUpdate("book-1", "user-123"))
                .thenReturn(Optional.of(BookEntry.builder().id("book-1").userId("user-123").build()));
        when(bookEntryRepository.save(any(BookEntry.class))).thenAnswer(invocation -> invocation.getArgument(0));

        assertEquals(999, updateProgress(999, null).getCurrentPage());
    }

    private BookResponse updateProgress(Integer currentPage, Integer pageCount) {
        return bookService.updateBook("book-1", "user-123",
                BookUpdateRequest.builder().currentPage(currentPage).pageCount(pageCount).build());
    }

    private void assertInvalidCurrentPage(Integer currentPage, Integer pageCount) {
        CodedStatusException ex = assertThrows(CodedStatusException.class,
                () -> updateProgress(currentPage, pageCount));
        assertEquals(400, ex.getStatusCode().value());
        assertEquals("VALIDATION_ERROR", ex.getCode());
    }

    private void assertInvalidDateRange(Executable action) {
        CodedStatusException ex = assertThrows(CodedStatusException.class, action);
        assertEquals(400, ex.getStatusCode().value());
        assertEquals("INVALID_DATE_RANGE", ex.getCode());
    }

    private BookEntry datedBook() {
        return BookEntry.builder().id("book-1").userId("user-123")
                .plannedStart(LocalDate.of(2026, 1, 1)).plannedFinish(LocalDate.of(2026, 1, 10))
                .startedAt(LocalDate.of(2026, 1, 2)).finishedAt(LocalDate.of(2026, 1, 9)).build();
    }
}
