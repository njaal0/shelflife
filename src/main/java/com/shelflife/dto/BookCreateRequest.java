package com.shelflife.dto;

import com.shelflife.util.StorableDate;
import com.shelflife.util.StorableText;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDate;
import java.util.List;

/**
 * Request payload for creating a new saved book entry.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "Request payload for creating a new saved book entry.")
public class BookCreateRequest {

    /** Most authors a book can have. Each is a row, so it also limits how much an import writes. */
    public static final int MAX_AUTHORS = 50;

    @StorableText(message = "Google Books ID must not contain NUL characters")
    @Size(max = 255, message = "Google Books ID must not exceed 255 characters")
    @Schema(description = "Google Books volume identifier.", example = "NggnmAEACAAJ")
    private String googleBookId;

    @Schema(description = "ISBN-10 or ISBN-13 (hyphens/spaces allowed).", example = "978-0134685991")
    private String isbn;

    @StorableText(message = "Title must not contain NUL characters")
    @NotBlank(message = "Title is required")
    @Size(max = 500, message = "Title must not exceed 500 characters")
    @Schema(description = "Book title.", example = "Effective Java", requiredMode = Schema.RequiredMode.REQUIRED)
    private String title;

    @Size(max = MAX_AUTHORS, message = "A book must not have more than " + MAX_AUTHORS + " authors")
    @Schema(description = "List of author names.")
    private List<@Size(max = 255, message = "Author name must not exceed 255 characters")
            @StorableText(message = "Author name must not contain NUL characters") String> authors;

    @StorableText(message = "Cover image URL must not contain NUL characters")
    @Size(max = 2048, message = "Cover image URL must not exceed 2048 characters")
    @Schema(description = "URL of the book cover thumbnail.")
    private String coverImageUrl;

    @NotBlank(message = "Shelf is required")
    @Schema(description = "Reading shelf.", allowableValues = {"reading", "finished", "want-to-read"}, requiredMode = Schema.RequiredMode.REQUIRED)
    private String shelf;

    @Min(value = 1, message = "Invalid rating. Must be between 1 and 5")
    @Max(value = 5, message = "Invalid rating. Must be between 1 and 5")
    @Schema(description = "User rating between 1 and 5 (standard star scale).", minimum = "1", maximum = "5")
    private Integer rating;

    @StorableText(message = "Notes must not contain NUL characters")
    @Size(max = 5000, message = "Notes must not exceed 5000 characters")
    @Schema(description = "User notes about the book.")
    private String notes;

    @StorableDate
    @Schema(description = "Date the user started reading (ISO-8601).", example = "2024-01-15")
    private LocalDate startedAt;

    @StorableDate
    @Schema(description = "Date the user finished reading (ISO-8601).", example = "2024-03-22")
    private LocalDate finishedAt;

    @Min(value = 1, message = "Invalid page count. Must be between 1 and 50000")
    @Max(value = 50000, message = "Invalid page count. Must be between 1 and 50000")
    @Schema(description = "Number of pages. When omitted, it is looked up from Google Books if googleBookId is present.", example = "416", minimum = "1", maximum = "50000")
    private Integer pageCount;
}