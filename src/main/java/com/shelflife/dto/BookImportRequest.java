package com.shelflife.dto;

import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * Request payload for importing several books at once.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "Request payload for importing several books at once.")
public class BookImportRequest {

    private static final int MAX_BOOKS = 200;

    /**
     * Books to import, each in the shape of {@link BookImportItem}. They are converted one by one
     * later, because a value of the wrong type in one book must not make the request unreadable.
     */
    @NotNull(message = "A list of books is required")
    @Size(min = 1, max = MAX_BOOKS, message = "Between 1 and " + MAX_BOOKS + " books can be imported at a time")
    @ArraySchema(schema = @Schema(implementation = BookImportItem.class), minItems = 1, maxItems = MAX_BOOKS,
            arraySchema = @Schema(description = "Books to import.", requiredMode = Schema.RequiredMode.REQUIRED))
    private List<JsonNode> books;
}
