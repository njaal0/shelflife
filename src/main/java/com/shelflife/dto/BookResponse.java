package com.shelflife.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * API response payload for a single saved book entry.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "A saved book entry belonging to the authenticated user.")
public class BookResponse {

    @Schema(description = "Unique book-entry identifier.", example = "64f1a2b3c4d5e6f7a8b9c0d1")
    private String id;

    @Schema(description = "Owner user identifier.", example = "uid-abc123")
    private String userId;

    @Schema(description = "Google Books volume identifier.", example = "NggnmAEACAAJ")
    private String googleBookId;

    @Schema(description = "Normalized ISBN-10 or ISBN-13.", example = "9780134685991")
    private String isbn;

    @Schema(description = "Book title.", example = "Effective Java")
    private String title;

    @Schema(description = "List of author names.")
    private List<String> authors;

    @Schema(description = "URL of the book cover thumbnail.")
    private String coverImageUrl;

    @Schema(description = "Reading shelf the book belongs to.", allowableValues = {"reading", "finished", "want-to-read"})
    private String shelf;

    @Schema(description = "User rating between 1 and 5 (standard star scale).", minimum = "1", maximum = "5")
    private Integer rating;

    @Schema(description = "User notes about the book.")
    private String notes;

    @Schema(description = "Date the user plans to start reading (ISO-8601).", example = "2024-01-15")
    private LocalDate plannedStart;

    @Schema(description = "Date the user plans to finish reading (ISO-8601).", example = "2024-03-22")
    private LocalDate plannedFinish;

    @Schema(description = "Date the user started reading (ISO-8601).", example = "2024-01-15")
    private LocalDate startedAt;

    @Schema(description = "Date the user finished reading (ISO-8601).", example = "2024-03-22")
    private LocalDate finishedAt;

    @Schema(description = "Number of pages, or null when unknown.", example = "416")
    private Integer pageCount;

    @Schema(description = "Page the user has reached, or null when not recorded. Can be above pageCount if that was lowered later.", example = "120")
    private Integer currentPage;

    @Schema(description = "Timestamp when the entry was first created.")
    private LocalDateTime createdAt;
}
