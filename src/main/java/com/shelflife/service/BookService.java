package com.shelflife.service;

import com.shelflife.dto.BookCreateRequest;
import com.shelflife.dto.BookRatingSummaryResponse;
import com.shelflife.dto.BookReadingDatesRequest;
import com.shelflife.dto.BookResponse;
import com.shelflife.dto.BookScheduleRequest;
import com.shelflife.dto.BookUpdateRequest;
import com.shelflife.dto.PagedResponse;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.ErrorCodes;
import com.shelflife.model.BookEntry;
import com.shelflife.repository.BookEntryRepository;
import com.shelflife.util.Isbns;
import com.shelflife.util.UniqueViolations;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class BookService {

    private static final Set<String> ALLOWED_SHELVES = Set.of("reading", "finished", "want-to-read");

    private final BookEntryRepository bookEntryRepository;
    private final UserService userService;
    private final GoogleBooksService googleBooksService;
    private final PageCountLookupLimiter pageCountLookupLimiter;

    /**
     * Returns a paginated list of all saved books for the given user, oldest first.
     *
     * @param userId authenticated principal identifier
     * @param page zero-based page index
     * @param size maximum number of results per page
     * @return paged book entries
     */
    public PagedResponse<BookResponse> getBooksForUser(String userId, int page, int size) {
        userService.assertUserExists(userId);
        Pageable pageable = PageRequest.of(page, size);
        Page<BookEntry> result = bookEntryRepository.findByUserId(userId, pageable);
        return toPagedResponse(result, page, size);
    }

    /**
     * Returns a paginated list of books on the specified shelf for the given user, oldest first.
     *
     * @param userId authenticated principal identifier
     * @param shelf shelf name to filter by
     * @param page zero-based page index
     * @param size maximum number of results per page
     * @return paged book entries for the shelf
     */
    public PagedResponse<BookResponse> getBooksForUserByShelf(String userId, String shelf, int page, int size) {
        userService.assertUserExists(userId);
        validateShelf(shelf);
        Pageable pageable = PageRequest.of(page, size);
        Page<BookEntry> result = bookEntryRepository.findByUserIdAndShelf(userId, shelf, pageable);
        return toPagedResponse(result, page, size);
    }

    /**
     * Returns a single saved book belonging to the given user.
     *
     * @param id book-entry identifier
     * @param userId authenticated principal identifier
     * @return book response payload
     */
    public BookResponse getBookForUser(String id, String userId) {
        userService.assertUserExists(userId);
        BookEntry entry = bookEntryRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Book entry not found"));
        return toResponse(entry);
    }

    /**
     * Returns the community rating summary for a book — the average, count, and
     * 1-5 distribution of ratings across every user who has saved it.
     *
     * @param googleBookId Google Books volume identifier
     * @return rating summary; {@code averageRating} is null and {@code ratingCount} is 0
     *         when nobody has rated this book yet
     */
    public BookRatingSummaryResponse getRatingSummary(String googleBookId) {
        if (googleBookId == null || googleBookId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "googleBookId is required");
        }

        List<Integer> ratings = bookEntryRepository.findByGoogleBookIdAndRatingIsNotNull(googleBookId)
                .stream()
                .map(BookEntry::getRating)
                .toList();

        Map<Integer, Long> distribution = new LinkedHashMap<>();
        for (int star = 1; star <= 5; star++) {
            distribution.put(star, 0L);
        }
        for (Integer rating : ratings) {
            distribution.merge(rating, 1L, Long::sum);
        }

        Double average = ratings.isEmpty()
                ? null
                : roundToOneDecimal(ratings.stream().mapToInt(Integer::intValue).average().orElse(0));

        return BookRatingSummaryResponse.builder()
                .googleBookId(googleBookId)
                .averageRating(average)
                .ratingCount(ratings.size())
                .distribution(distribution)
                .build();
    }

    /**
     * Saves a new book entry for the given user, rejecting duplicates.
     *
     * <p>When the request has no page count but does have a Google Books volume id, the count
     * is looked up once on a best-effort basis; the book is saved without one if that fails.
     *
     * @param userId authenticated principal identifier
     * @param request book creation payload
     * @return saved book response payload
     */
    public BookResponse createBook(String userId, BookCreateRequest request) {
        userService.assertUserExists(userId);
        validateNewBook(request);

        String normalizedIsbn = normalizeIsbn(request.getIsbn());
        checkForDuplicate(userId, normalizedIsbn, request.getGoogleBookId());

        Integer pageCount = request.getPageCount();
        // Past the lookup limit, the book is saved without a page count rather than refused.
        if (pageCount == null && blankToNull(request.getGoogleBookId()) != null
                && pageCountLookupLimiter.tryCountLookup(userId)) {
            pageCount = googleBooksService.getPageCount(request.getGoogleBookId());
            // The lookup can take seconds, so the same book may have been added meanwhile.
            checkForDuplicate(userId, normalizedIsbn, request.getGoogleBookId());
        }

        BookEntry bookEntry = newEntry(userId, request, normalizedIsbn, pageCount, LocalDateTime.now());

        try {
            return toResponse(bookEntryRepository.save(bookEntry));
        } catch (DataIntegrityViolationException ex) {
            // A concurrent request can still insert the book first. Other violations, such as a
            // value too long for its column, are not duplicates.
            if (UniqueViolations.isUniqueViolation(ex)) {
                throw alreadyOnShelf();
            }
            throw ex;
        }
    }

    /**
     * Applies partial updates to an existing book entry.
     *
     * <p>Dates and the current page are only checked when the request changes them, so that a book
     * can still be edited if what was stored earlier would not pass.
     *
     * @param id book-entry identifier
     * @param userId authenticated principal identifier
     * @param request partial update payload
     * @return updated book response payload
     */
    @Transactional
    public BookResponse updateBook(String id, String userId, BookUpdateRequest request) {
        BookEntry existing = getBookForChange(id, userId);

        if (request.getShelf() != null) {
            validateShelf(request.getShelf());
            existing.setShelf(request.getShelf());
        }
        if (request.getRating() != null) {
            validateRating(request.getRating());
            existing.setRating(request.getRating());
        }
        if (request.getNotes() != null) {
            existing.setNotes(request.getNotes());
        }
        if (request.getIsbn() != null) {
            existing.setIsbn(normalizeIsbn(request.getIsbn()));
        }
        if (request.getStartedAt() != null) {
            existing.setStartedAt(request.getStartedAt());
        }
        if (request.getFinishedAt() != null) {
            existing.setFinishedAt(request.getFinishedAt());
        }
        if (request.getStartedAt() != null || request.getFinishedAt() != null) {
            validateDateRange(existing.getStartedAt(), existing.getFinishedAt());
        }
        if (request.getPageCount() != null) {
            existing.setPageCount(request.getPageCount());
        }
        if (request.getCurrentPage() != null) {
            validateCurrentPage(request.getCurrentPage(), existing.getPageCount());
            existing.setCurrentPage(request.getCurrentPage());
        }

        try {
            BookEntry saved = bookEntryRepository.save(existing);
            bookEntryRepository.flush();
            return toResponse(saved);
        } catch (DataIntegrityViolationException ex) {
            // The ISBN belongs to another book of this user.
            if (UniqueViolations.isUniqueViolation(ex)) {
                throw alreadyOnShelf();
            }
            throw ex;
        }
    }

    /**
     * Deletes a saved book entry belonging to the given user.
     *
     * @param id book-entry identifier
     * @param userId authenticated principal identifier
     */
    public void deleteBook(String id, String userId) {
        userService.assertUserExists(userId);
        BookEntry existing = bookEntryRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Book entry not found"));
        bookEntryRepository.delete(existing);
    }

    /**
     * Sets when the user plans to read a book, replacing both dates.
     *
     * @param id book-entry identifier
     * @param userId authenticated principal identifier
     * @param request planned dates; null clears a date
     * @return updated book response payload
     */
    @Transactional
    public BookResponse scheduleBook(String id, String userId, BookScheduleRequest request) {
        BookEntry existing = getBookForChange(id, userId);
        validateDateRange(request.getPlannedStart(), request.getPlannedFinish());
        existing.setPlannedStart(request.getPlannedStart());
        existing.setPlannedFinish(request.getPlannedFinish());
        return toResponse(bookEntryRepository.save(existing));
    }

    /**
     * Sets when the user actually read a book, replacing both dates.
     *
     * @param id book-entry identifier
     * @param userId authenticated principal identifier
     * @param request actual dates; null clears a date
     * @return updated book response payload
     */
    @Transactional
    public BookResponse setReadingDates(String id, String userId, BookReadingDatesRequest request) {
        BookEntry existing = getBookForChange(id, userId);
        validateDateRange(request.getStartedAt(), request.getFinishedAt());
        existing.setStartedAt(request.getStartedAt());
        existing.setFinishedAt(request.getFinishedAt());
        return toResponse(bookEntryRepository.save(existing));
    }

    /**
     * Clears a book's planned dates, taking it off the calendar. The actual dates stay.
     *
     * <p>A dedicated action rather than {@code updateBook} because a partial update can't
     * distinguish "clear this field" from "field omitted" — both arrive as {@code null}.
     *
     * @param id book-entry identifier
     * @param userId authenticated principal identifier
     * @return updated book response payload
     */
    @Transactional
    public BookResponse unscheduleBook(String id, String userId) {
        BookEntry existing = getBookForChange(id, userId);
        existing.setPlannedStart(null);
        existing.setPlannedFinish(null);
        return toResponse(bookEntryRepository.save(existing));
    }

    /**
     * Removes a book's rating.
     *
     * <p>A dedicated action for the same reason as {@link #unscheduleBook}: {@code updateBook}
     * treats a null rating as unchanged.
     *
     * @param id book-entry identifier
     * @param userId authenticated principal identifier
     * @return updated book response payload
     */
    @Transactional
    public BookResponse clearRating(String id, String userId) {
        userService.assertUserExists(userId);
        BookEntry existing = bookEntryRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Book entry not found"));
        existing.setRating(null);
        return toResponse(bookEntryRepository.save(existing));
    }

    /**
     * Looks up a saved book's page count from Google Books and stores it when found.
     *
     * <p>A page count saved by another request while the lookup was running is kept. Lookups are
     * limited per user; a book without a Google Books volume id needs none and is not counted.
     *
     * @param id book-entry identifier
     * @param userId authenticated principal identifier
     * @return current book response payload; its page count is unchanged when nothing was found
     */
    public BookResponse lookupPageCount(String id, String userId) {
        BookResponse book = getBookForUser(id, userId);
        if (blankToNull(book.getGoogleBookId()) == null) {
            return book;
        }
        pageCountLookupLimiter.countLookup(userId);
        Integer pageCount = googleBooksService.getPageCount(book.getGoogleBookId());
        // The lookup can take seconds, so update just this column and return the current row
        // rather than saving back a copy read before the call.
        if (pageCount != null) {
            bookEntryRepository.updatePageCount(id, userId, book.getPageCount(), pageCount);
        }
        return getBookForUser(id, userId);
    }

    /**
     * Checks the values of a new book that the annotations on the request do not cover.
     *
     * @param request book creation payload
     */
    void validateNewBook(BookCreateRequest request) {
        validateShelf(request.getShelf());
        validateRating(request.getRating());
        validateDateRange(request.getStartedAt(), request.getFinishedAt());
    }

    /**
     * Builds the entry for a new book, without saving it.
     *
     * @param userId owner user id
     * @param request validated book creation payload
     * @param isbn normalized ISBN; null for none
     * @param pageCount page count to store; null when unknown
     * @param createdAt creation time to store
     * @return unsaved entry
     */
    BookEntry newEntry(String userId, BookCreateRequest request, String isbn, Integer pageCount,
                       LocalDateTime createdAt) {
        return BookEntry.builder()
                .userId(userId)
                .googleBookId(blankToNull(request.getGoogleBookId()))
                .isbn(isbn)
                .title(request.getTitle())
                .authors(request.getAuthors())
                .coverImageUrl(request.getCoverImageUrl())
                .shelf(request.getShelf())
                .rating(request.getRating())
                .notes(request.getNotes())
                .startedAt(request.getStartedAt())
                .finishedAt(request.getFinishedAt())
                .pageCount(pageCount)
                .createdAt(createdAt)
                .build();
    }

    /**
     * Maps a {@link BookEntry} domain object to a {@link BookResponse} DTO.
     *
     * @param entry domain object to map
     * @return corresponding response DTO
     */
    BookResponse toResponse(BookEntry entry) {
        return BookResponse.builder()
                .id(entry.getId())
                .userId(entry.getUserId())
                .googleBookId(entry.getGoogleBookId())
                .isbn(entry.getIsbn())
                .title(entry.getTitle())
                .authors(entry.getAuthors())
                .coverImageUrl(entry.getCoverImageUrl())
                .shelf(entry.getShelf())
                .rating(entry.getRating())
                .notes(entry.getNotes())
                .plannedStart(entry.getPlannedStart())
                .plannedFinish(entry.getPlannedFinish())
                .startedAt(entry.getStartedAt())
                .finishedAt(entry.getFinishedAt())
                .pageCount(entry.getPageCount())
                .currentPage(entry.getCurrentPage())
                .createdAt(entry.getCreatedAt())
                .build();
    }

    /**
     * Locks the book, because only changed columns are written: with an outdated copy, a date that
     * looks unchanged would be skipped and could end up paired with one from another request, and
     * values would be checked against others that are no longer stored.
     */
    private BookEntry getBookForChange(String id, String userId) {
        userService.assertUserExists(userId);
        return bookEntryRepository.findByIdAndUserIdForUpdate(id, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Book entry not found"));
    }

    private PagedResponse<BookResponse> toPagedResponse(Page<BookEntry> page, int requestedPage, int requestedSize) {
        List<BookResponse> content = page.getContent().stream().map(this::toResponse).toList();
        return PagedResponse.<BookResponse>builder()
                .content(content)
                .page(requestedPage)
                .size(requestedSize)
                .totalElements(page.getTotalElements())
                .totalPages(page.getTotalPages())
                .build();
    }

    private void checkForDuplicate(String userId, String normalizedIsbn, String googleBookId) {
        if (normalizedIsbn != null && Isbns.equivalentForms(normalizedIsbn).stream()
                .anyMatch(isbn -> bookEntryRepository.existsByUserIdAndIsbn(userId, isbn))) {
            throw alreadyOnShelf();
        }
        if (googleBookId != null && !googleBookId.isBlank()
                && bookEntryRepository.existsByUserIdAndGoogleBookId(userId, googleBookId)) {
            throw alreadyOnShelf();
        }
    }

    private ResponseStatusException alreadyOnShelf() {
        return new CodedStatusException(HttpStatus.CONFLICT, ErrorCodes.BOOK_ALREADY_ON_SHELF,
                "Book is already on your shelf");
    }

    private String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }

    private void validateShelf(String shelf) {
        if (shelf == null || !ALLOWED_SHELVES.contains(shelf)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Invalid shelf. Allowed values: reading, finished, want-to-read");
        }
    }

    private void validateRating(Integer rating) {
        if (rating != null && (rating < 1 || rating > 5)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid rating. Must be between 1 and 5");
        }
    }

    private void validateDateRange(LocalDate start, LocalDate finish) {
        if (start != null && finish != null && finish.isBefore(start)) {
            throw new CodedStatusException(HttpStatus.BAD_REQUEST, ErrorCodes.INVALID_DATE_RANGE,
                    "The finish date must not be before the start date");
        }
    }

    private void validateCurrentPage(int currentPage, Integer pageCount) {
        if (pageCount != null && currentPage > pageCount) {
            throw new CodedStatusException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR,
                    "Current page must not be above the book's page count of " + pageCount);
        }
    }

    private String normalizeIsbn(String isbn) {
        if (isbn == null || isbn.isBlank()) {
            return null;
        }
        return Isbns.parse(isbn).orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Invalid isbn format. Use ISBN-10 or ISBN-13."));
    }

    private double roundToOneDecimal(double value) {
        return Math.round(value * 10.0) / 10.0;
    }
}
