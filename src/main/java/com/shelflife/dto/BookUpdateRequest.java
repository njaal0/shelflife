package com.shelflife.dto;

import com.shelflife.util.StorableDate;
import com.shelflife.util.StorableText;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDate;

/**
 * Request payload for partially updating a saved book entry.
 * <p>
 * All fields are optional. To update a field, include it in the request payload with a non-null value.
 * To leave a field unchanged, either omit it from the payload or set it to null.
 * </p>
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "Request payload for partially updating a saved book entry.")
public class BookUpdateRequest {

    @Schema(description = "ISBN-10 or ISBN-13 (hyphens/spaces allowed).", example = "978-0132350884")
    private String isbn;

    @Schema(description = "Reading shelf.", allowableValues = {"reading", "finished", "want-to-read"})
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
    @Schema(description = "Number of pages.", example = "416", minimum = "1", maximum = "50000")
    private Integer pageCount;

    @Min(value = 0, message = "Invalid current page. Must be between 0 and 50000")
    @Max(value = 50000, message = "Invalid current page. Must be between 0 and 50000")
    @Schema(description = "Page the user has reached. Must not be above the book's page count, if that is known.", example = "120", minimum = "0", maximum = "50000")
    private Integer currentPage;
}