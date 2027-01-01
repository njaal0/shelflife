package com.shelflife.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Outcome of importing one book.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "Outcome of importing one book.")
public class BookImportResult {

    /**
     * What happened to an imported book.
     */
    public enum Status {
        /** The book was saved. */
        CREATED,
        /** The user, or an earlier book in the request, already had it. Nothing was changed. */
        DUPLICATE,
        /** The book has invalid fields and was not saved. */
        INVALID
    }

    @Schema(description = "Zero-based position of the book in the request.", example = "0")
    private int index;

    @Schema(description = "What happened to the book.")
    private Status status;

    @Schema(description = "What is wrong with the book. Null unless the status is INVALID.", nullable = true)
    private String message;

    @Schema(description = "The saved book. Null unless the status is CREATED.", nullable = true)
    private BookResponse book;

    /**
     * Reports a saved book.
     *
     * @param index position in the request
     * @param book saved book
     * @return result
     */
    public static BookImportResult created(int index, BookResponse book) {
        return new BookImportResult(index, Status.CREATED, null, book);
    }

    /**
     * Reports a book that was already there.
     *
     * @param index position in the request
     * @return result
     */
    public static BookImportResult duplicate(int index) {
        return new BookImportResult(index, Status.DUPLICATE, null, null);
    }

    /**
     * Reports a book that cannot be saved.
     *
     * @param index position in the request
     * @param message what is wrong with it
     * @return result
     */
    public static BookImportResult invalid(int index, String message) {
        return new BookImportResult(index, Status.INVALID, message, null);
    }
}
