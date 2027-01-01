package com.shelflife.controller;

import com.shelflife.dto.BookCreateRequest;
import com.shelflife.dto.BookImportRequest;
import com.shelflife.dto.BookImportResponse;
import com.shelflife.dto.BookReadingDatesRequest;
import com.shelflife.dto.BookResponse;
import com.shelflife.dto.BookScheduleRequest;
import com.shelflife.dto.BookUpdateRequest;
import com.shelflife.dto.PagedResponse;
import com.shelflife.service.BookImportService;
import com.shelflife.service.BookService;
import com.shelflife.util.PaginationValidator;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
@Tag(name = "Books", description = "Save, browse, and manage books on reading shelves.")
@SecurityRequirement(name = "bearerAuth")
public class BookController {

    private final BookService bookService;
    private final BookImportService bookImportService;

    @Operation(summary = "List all saved books", description = "Returns a paginated list of all books saved by the authenticated user across all shelves, oldest first.")
    @ApiResponse(responseCode = "200", description = "Paginated book list")
    @ApiResponse(responseCode = "401", description = "Missing or invalid bearer token", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @GetMapping("/shelves")
    public PagedResponse<BookResponse> getAllShelves(
            @Parameter(description = "Zero-based page index") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "Maximum results per page") @RequestParam(defaultValue = "20") int size,
            Authentication authentication) {
        PaginationValidator.validatePageAndSize(page, size);
        return bookService.getBooksForUser(getUserId(authentication), page, size);
    }

    @Operation(summary = "List books on a shelf", description = "Returns a paginated list of books on the specified shelf for the authenticated user, oldest first.")
    @ApiResponse(responseCode = "200", description = "Paginated shelf list")
    @ApiResponse(responseCode = "400", description = "Unknown shelf name", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "401", description = "Missing or invalid bearer token", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @GetMapping("/shelves/{shelf}")
    public PagedResponse<BookResponse> getShelf(
            @PathVariable String shelf,
            @Parameter(description = "Zero-based page index") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "Maximum results per page") @RequestParam(defaultValue = "20") int size,
            Authentication authentication) {
        PaginationValidator.validatePageAndSize(page, size);
        return bookService.getBooksForUserByShelf(getUserId(authentication), shelf, page, size);
    }

    @Operation(summary = "Save a book", description = "Adds a new book to the authenticated user's shelf. Title and shelf are required.")
    @ApiResponse(responseCode = "201", description = "Book created")
    @ApiResponse(responseCode = "400", description = "Validation error or invalid shelf/rating/ISBN", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "401", description = "Missing or invalid bearer token", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "409", description = "Book already on shelf", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @PostMapping("/books")
    @ResponseStatus(HttpStatus.CREATED)
    public BookResponse createBook(@Valid @RequestBody BookCreateRequest request, Authentication authentication) {
        return bookService.createBook(getUserId(authentication), request);
    }

    /**
     * Adds many books at once, with a separate result for each.
     *
     * @param request books to import
     * @param authentication authenticated user principal
     * @return one result per book, in the same order
     */
    @Operation(summary = "Import books", description = "Saves up to 200 books. Each book gets its own result, so an invalid book or a duplicate does not affect the others, and existing books are never changed. "
            + "A book is a duplicate if the user, or an earlier book in the request, has the same ISBN (ISBN-10 and ISBN-13 are treated as equal), or, when either has no ISBN, the same title and first author. An invalid ISBN is left out.")
    @ApiResponse(responseCode = "200", description = "One result per book, in the same order")
    @ApiResponse(responseCode = "400", description = "No list of books, or not between 1 and 200 books", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "401", description = "Missing or invalid bearer token", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "409", description = "Another import by this user is still running", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "429", description = "Too many imports by this user", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @PostMapping("/books/import")
    public BookImportResponse importBooks(@Valid @RequestBody BookImportRequest request, Authentication authentication) {
        return bookImportService.importBooks(getUserId(authentication), request.getBooks());
    }

    @Operation(summary = "Update a saved book", description = "Applies partial updates (shelf, rating, notes, actual reading dates, ISBN, page count, current page) to a saved book entry. All request fields are optional.")
    @ApiResponse(responseCode = "200", description = "Book updated")
    @ApiResponse(responseCode = "400", description = "Validation error", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "401", description = "Missing or invalid bearer token", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "404", description = "Book not found", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @PutMapping("/books/{id}")
    public BookResponse updateBook(@PathVariable String id,
                                   @Valid @RequestBody BookUpdateRequest request,
                                   Authentication authentication) {
        return bookService.updateBook(id, getUserId(authentication), request);
    }

    /**
     * Sets when the user plans to read a saved book.
     *
     * @param id user-scoped book-entry id
     * @param request planned dates; null clears a date
     * @param authentication authenticated user principal
     * @return updated book entry
     */
    @Operation(summary = "Schedule a book", description = "Sets both planned dates exactly as sent, without changing anything else. A null date is cleared.")
    @ApiResponse(responseCode = "200", description = "Schedule updated")
    @ApiResponse(responseCode = "400", description = "Invalid date, or finish before start", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "401", description = "Missing or invalid bearer token", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "404", description = "Book not found", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @PutMapping("/books/{id}/schedule")
    public BookResponse scheduleBook(@PathVariable String id,
                                     @Valid @RequestBody BookScheduleRequest request,
                                     Authentication authentication) {
        return bookService.scheduleBook(id, getUserId(authentication), request);
    }

    /**
     * Sets when the user actually read a saved book.
     *
     * @param id user-scoped book-entry id
     * @param request actual dates; null clears a date
     * @param authentication authenticated user principal
     * @return updated book entry
     */
    @Operation(summary = "Set a book's reading dates", description = "Sets both actual dates exactly as sent, without changing anything else. A null date is cleared.")
    @ApiResponse(responseCode = "200", description = "Reading dates updated")
    @ApiResponse(responseCode = "400", description = "Invalid date, or finish before start", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "401", description = "Missing or invalid bearer token", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "404", description = "Book not found", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @PutMapping("/books/{id}/reading-dates")
    public BookResponse setReadingDates(@PathVariable String id,
                                        @Valid @RequestBody BookReadingDatesRequest request,
                                        Authentication authentication) {
        return bookService.setReadingDates(id, getUserId(authentication), request);
    }

    /**
     * Clears the planned dates of a saved book.
     *
     * @param id user-scoped book-entry id
     * @param authentication authenticated user principal
     * @return book entry without planned dates
     */
    @Operation(summary = "Clear a book's reading schedule", description = "Clears the planned dates, taking the book off the calendar without changing anything else.")
    @ApiResponse(responseCode = "200", description = "Schedule cleared")
    @ApiResponse(responseCode = "401", description = "Missing or invalid bearer token", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "404", description = "Book not found", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @DeleteMapping("/books/{id}/schedule")
    public BookResponse unscheduleBook(@PathVariable String id, Authentication authentication) {
        return bookService.unscheduleBook(id, getUserId(authentication));
    }

    /**
     * Removes the rating from a saved book.
     *
     * @param id user-scoped book-entry id
     * @param authentication authenticated user principal
     * @return book entry without a rating
     */
    @Operation(summary = "Remove a book's rating", description = "Clears the rating without changing anything else. Succeeds if the book has no rating.")
    @ApiResponse(responseCode = "200", description = "Rating removed")
    @ApiResponse(responseCode = "401", description = "Missing or invalid bearer token", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "404", description = "Book not found", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @DeleteMapping("/books/{id}/rating")
    public BookResponse clearRating(@PathVariable String id, Authentication authentication) {
        return bookService.clearRating(id, getUserId(authentication));
    }

    /**
     * Looks up a saved book's page count from Google Books and stores it when found.
     *
     * @param id user-scoped book-entry id
     * @param authentication authenticated user principal
     * @return book entry, with its page count unchanged when nothing was found
     */
    @Operation(summary = "Look up a book's page count", description = "Looks up the page count from Google Books and saves it on the book. The book is returned unchanged when Google Books has no page count or is unavailable.")
    @ApiResponse(responseCode = "200", description = "Book entry, updated if a page count was found")
    @ApiResponse(responseCode = "401", description = "Missing or invalid bearer token", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "404", description = "Book not found", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "429", description = "Too many lookups by this user", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @PostMapping("/books/{id}/page-count/lookup")
    public BookResponse lookupPageCount(@PathVariable String id, Authentication authentication) {
        return bookService.lookupPageCount(id, getUserId(authentication));
    }

    @Operation(summary = "Delete a saved book", description = "Removes a saved book entry from the authenticated user's shelf.")
    @ApiResponse(responseCode = "204", description = "Book deleted")
    @ApiResponse(responseCode = "401", description = "Missing or invalid bearer token", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "404", description = "Book not found", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @DeleteMapping("/books/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteBook(@PathVariable String id, Authentication authentication) {
        bookService.deleteBook(id, getUserId(authentication));
    }

    @Operation(summary = "Get a saved book", description = "Returns a single saved book entry belonging to the authenticated user.")
    @ApiResponse(responseCode = "200", description = "Book entry")
    @ApiResponse(responseCode = "401", description = "Missing or invalid bearer token", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "404", description = "Book not found", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @GetMapping("/books/{id}")
    public BookResponse getBook(@PathVariable String id, Authentication authentication) {
        return bookService.getBookForUser(id, getUserId(authentication));
    }

    private String getUserId(Authentication authentication) {
        return authentication.getName();
    }
}
