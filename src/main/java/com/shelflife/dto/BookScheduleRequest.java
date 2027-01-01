package com.shelflife.dto;

import com.shelflife.util.StorableDate;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDate;

/**
 * Request payload for setting when a user plans to read a book. Unlike in {@link BookUpdateRequest},
 * a null or missing date is cleared.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "Planned reading dates. Both are stored as sent; a null or missing date is cleared.")
public class BookScheduleRequest {

    @StorableDate
    @Schema(description = "Date the user plans to start reading (ISO-8601).", example = "2024-01-15", nullable = true)
    private LocalDate plannedStart;

    @StorableDate
    @Schema(description = "Date the user plans to finish reading (ISO-8601).", example = "2024-03-22", nullable = true)
    private LocalDate plannedFinish;
}
