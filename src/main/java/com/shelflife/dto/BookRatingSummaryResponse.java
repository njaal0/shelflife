package com.shelflife.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.Map;

/**
 * Community rating summary for a book, aggregated across every user who has
 * saved it under the same Google Books volume id.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "Aggregate rating summary for a book across all users.")
public class BookRatingSummaryResponse {

    @Schema(description = "Google Books volume identifier this summary is for.")
    private String googleBookId;

    @Schema(description = "Average rating across all users who rated this book, null if none have.")
    private Double averageRating;

    @Schema(description = "Number of users who have rated this book.")
    private long ratingCount;

    @Schema(description = "Count of ratings at each star value, keys 1-5.")
    private Map<Integer, Long> distribution;
}
