package com.shelflife.service;

import com.shelflife.dto.ReadingTestBookPlanResponse;
import com.shelflife.dto.ReadingTestResponse;
import com.shelflife.dto.PagedResponse;
import com.shelflife.dto.BookResponse;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.ErrorCodes;
import com.shelflife.model.ReadingTest;
import com.shelflife.model.ReadingTestStatus;
import com.shelflife.repository.ReadingTestRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Handles timed reading-speed calibration and user-scoped duration planning.
 */
@Service
@RequiredArgsConstructor
public class ReadingTestService {

    private static final int WORDS_PER_PAGE = 300;
    private static final int FALLBACK_PAGE_COUNT = 300;  // Typical novel length (260-350 pages)
    private static final String ACTIVE_TEST_EXISTS_MESSAGE = "An active reading speed test already exists";
    private static final String PROMPT_TEXT = "On a bright morning, Lina stepped out onto the balcony with a notebook, "
        + "a pencil, and a cup of tea. The city below was waking in layers: one bakery lifted its shutters, "
        + "a cyclist rang a bell at the corner, and a bus sighed as it stopped to collect passengers. "
        + "She decided to practice reading with focus, not speed, so she began by noticing each sentence "
        + "as a small idea that connected to the next. When she reached a difficult paragraph, she paused, "
        + "re-read it, and wrote one short summary line in the margin. The summary did not need to be perfect; "
        + "it only needed to capture meaning in her own words. After a few pages, she noticed that understanding "
        + "came from rhythm: read, reflect, and continue. She kept distractions away by placing her phone in "
        + "another room and setting a timer. By the time the tea cooled, she had finished a full passage and "
        + "could explain the main argument clearly. What surprised her most was not how much she had read, "
        + "but how calm she felt while reading with intention.";
    private static final int PROMPT_WORD_COUNT = countWords(PROMPT_TEXT);
    private static final Set<ReadingTestStatus> ACTIVE_STATUSES = Set.of(
            ReadingTestStatus.DRAFT,
            ReadingTestStatus.IN_PROGRESS
    );

    private final ReadingTestRepository readingTestRepository;
    private final BookService bookService;
    private final UserService userService;

    /**
     * Starts a new in-progress reading-speed calibration test.
     *
     * @param userId authenticated user id
     * @return created reading test
     */
    public ReadingTestResponse startTest(String userId) {
        userService.assertUserExists(userId);

    if (readingTestRepository.existsByUserIdAndStatusIn(userId, ACTIVE_STATUSES)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, ACTIVE_TEST_EXISTS_MESSAGE);
        }

        LocalDateTime now = LocalDateTime.now();
        ReadingTest test = ReadingTest.builder()
                .userId(userId)
                .status(ReadingTestStatus.IN_PROGRESS)
        .promptText(PROMPT_TEXT)
        .promptWordCount(PROMPT_WORD_COUNT)
                .startedAt(now)
                .createdAt(now)
                .updatedAt(now)
                .build();

        try {
            return toResponse(readingTestRepository.save(test));
        } catch (DataIntegrityViolationException ignored) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, ACTIVE_TEST_EXISTS_MESSAGE);
        }
    }

    /**
         * Completes calibration and calculates per-book reading estimates.
         *
         * <p>The measured speed is also saved on the user. Estimates use the page counts stored
         * on the books, so no external calls are made.
     *
     * @param userId authenticated user id
     * @param testId user-scoped test id
         * @param sampleReadSeconds elapsed seconds to read the prompt text
         * @param bookEntryIds selected user-scoped book ids; null or empty for none
         * @return reading estimate output
     */
        @Transactional
        public ReadingTestResponse completeTest(String userId,
                            String testId,
                            Integer sampleReadSeconds,
                            List<String> bookEntryIds) {
        userService.assertUserExists(userId);
        ReadingTest test = getTestForUserInternal(testId, userId);

        if (test.getStatus() != ReadingTestStatus.IN_PROGRESS) {
            throw new CodedStatusException(HttpStatus.CONFLICT, ErrorCodes.INVALID_READING_TEST_STATE,
                "Only in-progress tests can be completed");
        }

        if (sampleReadSeconds == null || sampleReadSeconds <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "sampleReadSeconds must be greater than 0");
        }

        if (test.getPromptWordCount() == null || test.getPromptWordCount() <= 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Reading test prompt metadata is missing");
        }

        List<String> selectedBookIds = bookEntryIds == null ? List.of() : bookEntryIds;
        Set<String> uniqueBookIds = new HashSet<>();
        for (String bookEntryId : selectedBookIds) {
            if (bookEntryId == null || bookEntryId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "bookEntryIds must not contain blank values");
            }
            if (!uniqueBookIds.add(bookEntryId)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "bookEntryIds must not contain duplicate values");
            }
        }

        double wordsPerMinute = roundToTwoDecimals(
            (test.getPromptWordCount() * 60.0) / sampleReadSeconds
        );
        if (wordsPerMinute <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "sampleReadSeconds is too large to measure a reading speed");
        }
        List<ReadingTest.BookPlanSnapshot> bookPlans = buildBookPlans(userId, selectedBookIds, wordsPerMinute, null);
        double totalEstimatedHours = roundToTwoDecimals(bookPlans.stream()
            .mapToDouble(plan -> plan.getEstimatedHours() == null ? 0.0 : plan.getEstimatedHours())
            .sum());
        double totalEstimatedDays = roundToTwoDecimals(totalEstimatedHours / 24.0);

        LocalDateTime now = LocalDateTime.now();
        test.setSampleReadSeconds(sampleReadSeconds);
        test.setWordsPerMinute(wordsPerMinute);
        // Hibernate modifies the collections of a managed entity in place, so they must be mutable.
        test.setSelectedBookEntryIds(new ArrayList<>(selectedBookIds));
        test.setBookPlans(new ArrayList<>(bookPlans));
        test.setTotalEstimatedHours(totalEstimatedHours);
        test.setTotalEstimatedDays(totalEstimatedDays);
        test.setDailyReadingMinutes(null);
        test.setTotalEstimatedDaysAtDailyReading(null);
        test.setStatus(ReadingTestStatus.SUBMITTED);
        test.setSubmittedAt(now);
        test.setUpdatedAt(now);
        userService.saveWordsPerMinute(userId, wordsPerMinute);

        return toResponse(readingTestRepository.save(test));
    }

        /**
         * Applies a daily reading commitment and calculates completion days.
         *
         * <p>The commitment is also saved on the user.
         *
         * @param userId authenticated user id
         * @param testId user-scoped reading test id
         * @param dailyReadingMinutes daily reading commitment in minutes
         * @return updated reading estimate output
         */
        @Transactional
        public ReadingTestResponse applyDailyPlan(String userId, String testId, Integer dailyReadingMinutes) {
        userService.assertUserExists(userId);
        ReadingTest test = getTestForUserInternal(testId, userId);

        if (test.getStatus() != ReadingTestStatus.SUBMITTED && test.getStatus() != ReadingTestStatus.SCORED) {
            throw new CodedStatusException(HttpStatus.CONFLICT, ErrorCodes.INVALID_READING_TEST_STATE,
                "Reading test must be completed before daily planning");
        }

        if (dailyReadingMinutes == null || dailyReadingMinutes <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "dailyReadingMinutes must be greater than 0");
        }

        List<ReadingTest.BookPlanSnapshot> bookPlans = test.getBookPlans() == null ? List.of() : test.getBookPlans();
        List<ReadingTest.BookPlanSnapshot> updatedBookPlans = bookPlans.stream()
            .map(plan -> {
                double estimatedDaysAtDailyReading = roundToTwoDecimals(
                    (plan.getEstimatedHours() * 60.0) / dailyReadingMinutes
                );
                plan.setEstimatedDaysAtDailyReading(estimatedDaysAtDailyReading);
                return plan;
            })
            .toList();

        double totalEstimatedDaysAtDailyReading = roundToTwoDecimals(updatedBookPlans.stream()
            .mapToDouble(plan -> plan.getEstimatedDaysAtDailyReading() == null ? 0.0 : plan.getEstimatedDaysAtDailyReading())
            .sum());

        test.setBookPlans(new ArrayList<>(updatedBookPlans));
        test.setDailyReadingMinutes(dailyReadingMinutes);
        test.setTotalEstimatedDaysAtDailyReading(totalEstimatedDaysAtDailyReading);
        test.setStatus(ReadingTestStatus.SCORED);
        test.setUpdatedAt(LocalDateTime.now());
        userService.saveDailyReadingMinutes(userId, dailyReadingMinutes);

        return toResponse(readingTestRepository.save(test));
        }

    /**
     * Gets one reading test for an authenticated user.
     *
     * @param testId test id
     * @param userId authenticated user id
     * @return reading test response
     */
    public ReadingTestResponse getTestForUser(String testId, String userId) {
        userService.assertUserExists(userId);
        return toResponse(getTestForUserInternal(testId, userId));
    }

    /**
     * Lists user-scoped reading tests with optional filters, returned as a paginated response.
     *
     * @param userId authenticated user id
     * @param status optional status filter
     * @param from optional created-date lower bound (inclusive)
     * @param to optional created-date upper bound (inclusive)
     * @param page zero-based page index
     * @param size maximum number of results per page
     * @return matching reading tests
     */
    public PagedResponse<ReadingTestResponse> listTestsForUser(
            String userId,
            ReadingTestStatus status,
            LocalDate from,
            LocalDate to,
            int page,
            int size
    ) {
        userService.assertUserExists(userId);

        if (from != null && to != null && from.isAfter(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "date range: from must be on or before to");
        }

        List<ReadingTest> tests = fetchTests(userId, status);
        List<ReadingTestResponse> filtered = tests.stream()
                .filter(test -> matchesDateRange(test, from, to))
                .map(this::toResponse)
                .toList();

        long totalElements = filtered.size();
        int totalPages = totalElements == 0 ? 1 : (int) Math.ceil((double) totalElements / size);

        // Safe pagination: calculate bounds and handle out-of-bounds pages
        int fromIndex = page * size;
        int toIndex = fromIndex + size;

        List<ReadingTestResponse> pageContent;
        if (fromIndex >= filtered.size()) {
            // Page is beyond available data; return empty list
            pageContent = List.of();
        } else {
            // Safe to take sublist (toIndex is clamped by subList contract)
            pageContent = filtered.subList(fromIndex, Math.min(toIndex, filtered.size()));
        }

        return PagedResponse.<ReadingTestResponse>builder()
                .content(pageContent)
                .page(page)
                .size(size)
                .totalElements(totalElements)
                .totalPages(totalPages)
                .build();
    }

    /**
     * Deletes all reading tests for a user.
     *
     * @param userId authenticated user id
     */
    @Transactional
    public void deleteTestsForUser(String userId) {
        readingTestRepository.deleteByUserId(userId);
    }

    private ReadingTest getTestForUserInternal(String testId, String userId) {
        return readingTestRepository.findByIdAndUserId(testId, userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Reading test not found"));
    }

    private List<ReadingTest> fetchTests(String userId, ReadingTestStatus status) {
        if (status != null) {
            return readingTestRepository.findByUserIdAndStatusOrderByCreatedAtDesc(userId, status);
        }

        return readingTestRepository.findByUserIdOrderByCreatedAtDesc(userId);
    }

    private boolean matchesDateRange(ReadingTest test, LocalDate from, LocalDate to) {
        if (test.getCreatedAt() == null) {
            return from == null && to == null;
        }

        LocalDate createdDate = test.getCreatedAt().toLocalDate();
        if (from != null && createdDate.isBefore(from)) {
            return false;
        }
        if (to != null && createdDate.isAfter(to)) {
            return false;
        }
        return true;
    }

        private List<ReadingTest.BookPlanSnapshot> buildBookPlans(String userId,
                                      List<String> bookEntryIds,
                                      double wordsPerMinute,
                                      Integer dailyReadingMinutes) {
        return bookEntryIds.stream()
            .map(bookEntryId -> buildBookPlan(userId, bookEntryId, wordsPerMinute, dailyReadingMinutes))
            .toList();
        }

        private ReadingTest.BookPlanSnapshot buildBookPlan(String userId,
                                   String bookEntryId,
                                   double wordsPerMinute,
                                   Integer dailyReadingMinutes) {
        BookResponse bookEntry = bookService.getBookForUser(bookEntryId, userId);
        Integer pageCount = bookEntry.getPageCount();
        boolean isPageCountEstimate = false;

        // Apply fallback estimate if the book has no stored page count
        if (pageCount == null || pageCount <= 0) {
            pageCount = FALLBACK_PAGE_COUNT;
            isPageCountEstimate = true;
        }

        double estimatedHours = roundToTwoDecimals((pageCount * WORDS_PER_PAGE) / wordsPerMinute / 60.0);
        double estimatedDays = roundToTwoDecimals(estimatedHours / 24.0);
        Double estimatedDaysAtDailyReading = null;
        if (dailyReadingMinutes != null && dailyReadingMinutes > 0) {
            estimatedDaysAtDailyReading = roundToTwoDecimals((estimatedHours * 60.0) / dailyReadingMinutes);
        }

        return ReadingTest.BookPlanSnapshot.builder()
            .bookEntryId(bookEntry.getId())
            .title(safeTitle(bookEntry))
            .pageCount(pageCount)
            .estimatedHours(estimatedHours)
            .estimatedDays(estimatedDays)
            .estimatedDaysAtDailyReading(estimatedDaysAtDailyReading)
            .isPageCountEstimate(isPageCountEstimate)
            .build();
        }

        private String safeTitle(BookResponse bookEntry) {
        if (bookEntry.getTitle() == null || bookEntry.getTitle().isBlank()) {
            return "Unknown title";
        }
        return bookEntry.getTitle();
        }

        private static int countWords(String text) {
        if (text == null || text.isBlank()) {
            return 0;
        }
        return text.trim().split("\\s+").length;
        }

        private double roundToTwoDecimals(double value) {
        return Math.round(value * 100.0) / 100.0;
        }

    private ReadingTestResponse toResponse(ReadingTest test) {
        DurationBreakdown totalDuration = toDurationBreakdown(test.getTotalEstimatedHours());

        return ReadingTestResponse.builder()
                .id(test.getId())
                .status(test.getStatus())
            .promptText(test.getPromptText())
            .promptWordCount(test.getPromptWordCount())
            .sampleReadSeconds(test.getSampleReadSeconds())
            .wordsPerMinute(test.getWordsPerMinute())
            .selectedBookEntryIds(test.getSelectedBookEntryIds() == null ? List.of() : test.getSelectedBookEntryIds())
            .bookPlans(test.getBookPlans() == null ? List.of() : test.getBookPlans().stream()
                .map(plan -> ReadingTestBookPlanResponse.builder()
                    .bookEntryId(plan.getBookEntryId())
                    .title(plan.getTitle())
                    .pageCount(plan.getPageCount())
                    .estimatedHours(plan.getEstimatedHours())
                    .estimatedDays(plan.getEstimatedDays())
                    .estimatedDaysAtDailyReading(plan.getEstimatedDaysAtDailyReading())
                    // Null-safe: pre-Phase-4 rows have no isPageCountEstimate value
                    .isPageCountEstimate(Boolean.TRUE.equals(plan.getIsPageCountEstimate()))
                    .build())
                .toList())
            .totalEstimatedHours(test.getTotalEstimatedHours())
            .totalEstimatedDays(test.getTotalEstimatedDays())
            .totalEstimatedDurationDays(totalDuration == null ? null : totalDuration.days())
            .totalEstimatedDurationHours(totalDuration == null ? null : totalDuration.hours())
            .dailyReadingMinutes(test.getDailyReadingMinutes())
            .totalEstimatedDaysAtDailyReading(test.getTotalEstimatedDaysAtDailyReading())
                .startedAt(test.getStartedAt())
                .submittedAt(test.getSubmittedAt())
                .createdAt(test.getCreatedAt())
                .updatedAt(test.getUpdatedAt())
                .build();
    }

    private DurationBreakdown toDurationBreakdown(Double totalEstimatedHours) {
        if (totalEstimatedHours == null || totalEstimatedHours < 0) {
            return null;
        }

        int days = (int) Math.floor(totalEstimatedHours / 24.0);
        double hours = roundToTwoDecimals(totalEstimatedHours - (days * 24.0));
        if (hours >= 24.0) {
            days += 1;
            hours = 0.0;
        }

        return new DurationBreakdown(days, hours);
    }

    private record DurationBreakdown(int days, double hours) {
    }
}
