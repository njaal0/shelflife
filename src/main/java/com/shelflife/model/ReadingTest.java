package com.shelflife.model;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Embeddable;
import jakarta.persistence.Entity;
import jakarta.persistence.Enumerated;
import jakarta.persistence.EnumType;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.List;

/**
 * Stores one user-scoped reading calibration and planning session.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Entity
@Table(name = "reading_tests")
public class ReadingTest {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private String id;
    private String userId;
    @Enumerated(EnumType.STRING)
    private ReadingTestStatus status;
    private String promptText;
    private Integer promptWordCount;
    private Integer sampleReadSeconds;
    private Double wordsPerMinute;
    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "reading_test_selected_books", joinColumns = @JoinColumn(name = "reading_test_id"))
    @OrderColumn(name = "idx")
    @Column(name = "book_entry_id")
    private List<String> selectedBookEntryIds;
    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "reading_test_book_plans", joinColumns = @JoinColumn(name = "reading_test_id"))
    @OrderColumn(name = "idx")
    private List<BookPlanSnapshot> bookPlans;
    private Double totalEstimatedHours;
    private Double totalEstimatedDays;
    private Integer dailyReadingMinutes;
    private Double totalEstimatedDaysAtDailyReading;
    private LocalDateTime startedAt;
    private LocalDateTime submittedAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    /**
     * Snapshot of a book duration estimate produced from a calibrated reading speed.
     */
    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Embeddable
    public static class BookPlanSnapshot {
        private String bookEntryId;
        private String title;
        private Integer pageCount;
        private Double estimatedHours;
        private Double estimatedDays;
        private Double estimatedDaysAtDailyReading;
        /**
         * Indicates whether the page count is a fallback estimate (true) or the one stored on the book (false).
         * When true, the frontend should show "estimated based on typical book length" in UI.
         */
        @Builder.Default
        private Boolean isPageCountEstimate = false;
    }
}
