package com.shelflife.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * API response payload for an import.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "Outcome of an import.")
public class BookImportResponse {

    @Schema(description = "One result per book in the request, in the same order.")
    private List<BookImportResult> results;
}
