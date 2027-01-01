package com.shelflife.controller;

import com.shelflife.dto.BookRatingSummaryResponse;
import com.shelflife.dto.BookSearchResult;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.ErrorCodes;
import com.shelflife.service.BookService;
import com.shelflife.service.GoogleBooksService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.regex.Pattern;

/**
 * Exposes public book-search and community-rating endpoints. No authentication required.
 */
@RestController
@RequestMapping("/api/books")
@RequiredArgsConstructor
@Tag(name = "Search", description = "Public Google Books search and community ratings. No authentication required.")
public class SearchController {

    private static final Pattern ISBN_10_PATTERN = Pattern.compile("^[0-9]{9}[0-9Xx]$");
    private static final Pattern ISBN_13_PATTERN = Pattern.compile("^[0-9]{13}$");

    private final GoogleBooksService googleBooksService;
    private final BookService bookService;

    /**
     * Searches books by metadata or ISBN.
     *
     * <p>A title, author, publisher, or ISBN is required; Google Books cannot search by year alone.
     * When {@code isbn} is provided, this endpoint runs in ISBN-only mode and ignores
     * title/author/publisher/year parameters.
     *
     * @param title optional book title filter
     * @param author optional author filter
     * @param publisher optional publisher filter
     * @param year optional publication year to narrow the results to
     * @param isbn optional ISBN-10/ISBN-13 filter (hyphens/spaces allowed)
     * @return list of matching books from Google Books
     */
    @Operation(
            summary = "Search books",
            description = "Searches Google Books by title, author, publisher, or ISBN, at least one of which is "
                    + "required. year only narrows the results of a title, author, or publisher search. "
                    + "When isbn is provided, ISBN-only search mode is used. "
                    + "Results are cached, for 24 hours by default. This endpoint is public — no Authorization header is required."
    )
    @ApiResponse(responseCode = "200", description = "List of matching books")
    @ApiResponse(responseCode = "400", description = "No title, author, publisher, or ISBN supplied, or invalid ISBN", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "429", description = "Too many searches from this client", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @ApiResponse(responseCode = "503", description = "Google Books API is temporarily unavailable", content = @Content(schema = @Schema(ref = "#/components/schemas/ErrorResponse")))
    @GetMapping("/search")
    public List<BookSearchResult> searchBooks(
            @RequestParam(required = false) String title,
            @RequestParam(required = false) String author,
            @RequestParam(required = false) String publisher,
            @RequestParam(required = false) String year,
            @RequestParam(required = false) String isbn) {

        String normalizedIsbn = normalizeIsbn(isbn);

        boolean hasQuery = (title != null && !title.isBlank())
                || (author != null && !author.isBlank())
                || (publisher != null && !publisher.isBlank())
                || normalizedIsbn != null;

        if (!hasQuery) {
            throw new CodedStatusException(HttpStatus.BAD_REQUEST, ErrorCodes.VALIDATION_ERROR,
                    "Search by title, author, publisher, or ISBN. A year can only narrow the results.");
        }

        if (normalizedIsbn != null) {
            return googleBooksService.searchBooks(null, null, null, null, normalizedIsbn);
        }

        return googleBooksService.searchBooks(title, author, publisher, year, null);
    }

    /**
     * Returns the community rating summary for a book — average, count, and
     * 1-5 distribution — aggregated across every user who has saved it.
     *
     * @param googleBookId Google Books volume identifier
     * @return rating summary
     */
    @Operation(
            summary = "Get a book's community rating",
            description = "Returns the average rating, rating count, and 1-5 star distribution across all "
                    + "users who have saved this book. This endpoint is public."
    )
    @ApiResponse(responseCode = "200", description = "Rating summary (zero ratings if nobody has rated it yet)")
    @GetMapping("/{googleBookId}/ratings")
    public BookRatingSummaryResponse getRatingSummary(@PathVariable String googleBookId) {
        return bookService.getRatingSummary(googleBookId);
    }

    private String normalizeIsbn(String isbn) {
        if (isbn == null || isbn.isBlank()) {
            return null;
        }

        String cleaned = isbn.replaceAll("[\\s-]", "").toUpperCase();
        if (ISBN_10_PATTERN.matcher(cleaned).matches() || ISBN_13_PATTERN.matcher(cleaned).matches()) {
            return cleaned;
        }

        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Invalid isbn format. Use ISBN-10 or ISBN-13.");
    }
}
