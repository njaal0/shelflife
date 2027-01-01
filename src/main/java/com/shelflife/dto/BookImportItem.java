package com.shelflife.dto;

import com.shelflife.util.StorableDate;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDate;
import java.util.List;

/**
 * One book in an import. Its limits are those of {@link BookCreateRequest}, which it is turned into
 * before it is checked. Only the date it was added, which that lacks, is checked here.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "One book in an import. Fields have the same limits as when saving a single book.")
public class BookImportItem {

    @Schema(description = "Book title.", example = "Effective Java", requiredMode = Schema.RequiredMode.REQUIRED)
    private String title;

    @Schema(description = "List of author names.")
    private List<String> authors;

    @Schema(description = "ISBN-10 or ISBN-13 (hyphens/spaces allowed). Anything else is ignored.", example = "978-0134685991")
    private String isbn;

    @Schema(description = "Reading shelf.", allowableValues = {"reading", "finished", "want-to-read"}, requiredMode = Schema.RequiredMode.REQUIRED)
    private String shelf;

    @Schema(description = "User rating between 1 and 5 (standard star scale).", minimum = "1", maximum = "5")
    private Integer rating;

    @Schema(description = "User notes about the book.")
    private String notes;

    @Schema(description = "Number of pages.", example = "416", minimum = "1", maximum = "50000")
    private Integer pageCount;

    @Schema(description = "Date the user started reading (ISO-8601).", example = "2024-01-15")
    private LocalDate startedAt;

    @Schema(description = "Date the user finished reading (ISO-8601).", example = "2024-03-22")
    private LocalDate finishedAt;

    @Schema(description = "Date the book was added where it comes from (ISO-8601), used as its creation date. Ignored if in the future.", example = "2023-12-01")
    @StorableDate
    private LocalDate addedAt;

    /**
     * Converts the book to the request for saving a single book, which carries the field limits.
     *
     * @return equivalent request, without the date the book was added
     */
    public BookCreateRequest toCreateRequest() {
        return BookCreateRequest.builder()
                .title(title)
                .authors(authors)
                .isbn(isbn)
                .shelf(shelf)
                .rating(rating)
                .notes(notes)
                .pageCount(pageCount)
                .startedAt(startedAt)
                .finishedAt(finishedAt)
                .build();
    }
}
