package com.shelflife.service;

import com.shelflife.dto.BookResponse;
import com.shelflife.dto.PagedResponse;
import com.shelflife.dto.ReadingTestResponse;
import com.shelflife.dto.ReadingTestBookPlanResponse;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.model.ReadingTest;
import com.shelflife.model.ReadingTestStatus;
import com.shelflife.repository.ReadingTestRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ReadingTestServiceTest {

    @Mock
    private ReadingTestRepository readingTestRepository;

    @Mock
    private BookService bookService;

    @Mock
    private UserService userService;

    @InjectMocks
    private ReadingTestService readingTestService;

    @Test
    void startTest_shouldCreateInProgressCalibration() {
        when(readingTestRepository.existsByUserIdAndStatusIn(any(), any())).thenReturn(false);
        when(readingTestRepository.save(any(ReadingTest.class))).thenAnswer(invocation -> {
            ReadingTest saved = invocation.getArgument(0);
            saved.setId("test-1");
            return saved;
        });

        ReadingTestResponse response = readingTestService.startTest("user-1");

        assertEquals("test-1", response.getId());
        assertEquals(ReadingTestStatus.IN_PROGRESS, response.getStatus());
        assertNotNull(response.getPromptText());
        assertNotNull(response.getPromptWordCount());
        verify(userService).assertUserExists("user-1");
        verify(readingTestRepository).save(any(ReadingTest.class));
    }

    @Test
    void startTest_shouldRejectWhenActiveTestExists() {
        when(readingTestRepository.existsByUserIdAndStatusIn(any(), any())).thenReturn(true);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> readingTestService.startTest("user-1"));

        assertEquals(409, ex.getStatusCode().value());
        assertEquals("An active reading speed test already exists", ex.getReason());
    }

    @Test
    void startTest_shouldRejectWhenConcurrentInsertHitsUniqueIndex() {
        when(readingTestRepository.existsByUserIdAndStatusIn(any(), any())).thenReturn(false);
        when(readingTestRepository.save(any(ReadingTest.class)))
                .thenThrow(new DataIntegrityViolationException("duplicate key"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> readingTestService.startTest("user-1"));

        assertEquals(409, ex.getStatusCode().value());
        assertEquals("An active reading speed test already exists", ex.getReason());
    }

    @Test
    void completeTest_shouldCalculateBookDurations() {
        ReadingTest test = ReadingTest.builder()
                .id("test-1")
                .userId("user-1")
                .status(ReadingTestStatus.IN_PROGRESS)
                .promptWordCount(250)
                .createdAt(LocalDateTime.now())
                .build();

        BookResponse book = BookResponse.builder()
                .id("book-1")
                .userId("user-1")
                .title("Clean Code")
                .pageCount(300)
                .build();

        when(readingTestRepository.findByIdAndUserId("test-1", "user-1")).thenReturn(Optional.of(test));
        when(bookService.getBookForUser("book-1", "user-1")).thenReturn(book);
        when(readingTestRepository.save(any(ReadingTest.class))).thenAnswer(invocation -> invocation.getArgument(0));

        ReadingTestResponse response = readingTestService.completeTest("user-1", "test-1", 75, List.of("book-1"));

        assertEquals(ReadingTestStatus.SUBMITTED, response.getStatus());
        assertEquals(200.0, response.getWordsPerMinute());
        assertEquals(1, response.getBookPlans().size());
        assertNotNull(response.getTotalEstimatedHours());
        assertEquals(0, response.getTotalEstimatedDurationDays());
        assertEquals(7.5, response.getTotalEstimatedDurationHours());
        assertFalse(response.getBookPlans().get(0).getIsPageCountEstimate());
        verify(userService).saveWordsPerMinute("user-1", 200.0);
        assertNotNull(response.getSubmittedAt());
    }

    @Test
    void completeTest_shouldUsePageCountFallbackWhenBookHasNoPageCount() {
        ReadingTest test = ReadingTest.builder()
                .id("test-1")
                .userId("user-1")
                .status(ReadingTestStatus.IN_PROGRESS)
                .promptWordCount(250)
                .createdAt(LocalDateTime.now())
                .build();

        BookResponse book = BookResponse.builder()
                .id("book-1")
                .userId("user-1")
                .googleBookId("g-1")
                .title("Unknown Length")
                .build();

        when(readingTestRepository.findByIdAndUserId("test-1", "user-1")).thenReturn(Optional.of(test));
        when(bookService.getBookForUser("book-1", "user-1")).thenReturn(book);
        when(readingTestRepository.save(any())).thenAnswer(i -> i.getArgument(0));

        ReadingTestResponse response = readingTestService.completeTest("user-1", "test-1", 75, List.of("book-1"));

        // Should succeed with fallback page count (300 pages)
        assertNotNull(response);
        assertFalse(response.getBookPlans().isEmpty());
        // Verify fallback estimate marker is true
        assertTrue(response.getBookPlans().get(0).getIsPageCountEstimate());
        assertEquals(300, response.getBookPlans().get(0).getPageCount());
    }

    @Test
    void applyDailyPlan_shouldCalculateDaysFromDailyMinutes() {
        ReadingTest test = ReadingTest.builder()
                .id("test-1")
                .userId("user-1")
                .status(ReadingTestStatus.SUBMITTED)
                .bookPlans(List.of(
                        ReadingTest.BookPlanSnapshot.builder()
                                .bookEntryId("book-1")
                                .title("Clean Code")
                                .pageCount(300)
                                .estimatedHours(7.5)
                                .estimatedDays(0.31)
                                .build()
                ))
                .createdAt(LocalDateTime.now())
                .build();

        when(readingTestRepository.findByIdAndUserId("test-1", "user-1")).thenReturn(Optional.of(test));
        when(readingTestRepository.save(any(ReadingTest.class))).thenAnswer(invocation -> invocation.getArgument(0));

        ReadingTestResponse response = readingTestService.applyDailyPlan("user-1", "test-1", 45);

        assertEquals(ReadingTestStatus.SCORED, response.getStatus());
        assertEquals(45, response.getDailyReadingMinutes());
        assertNotNull(response.getTotalEstimatedDaysAtDailyReading());
        verify(userService).saveDailyReadingMinutes("user-1", 45);
    }

    @Test
    void listTestsForUser_shouldApplyDateRangeFilter() {
        ReadingTest oldTest = ReadingTest.builder()
                .id("old")
                .userId("user-1")
                .status(ReadingTestStatus.SCORED)
                .createdAt(LocalDateTime.of(2026, 1, 1, 10, 0))
                .build();

        ReadingTest recentTest = ReadingTest.builder()
                .id("recent")
                .userId("user-1")
                .status(ReadingTestStatus.SCORED)
                .createdAt(LocalDateTime.of(2026, 3, 1, 10, 0))
                .build();

        when(readingTestRepository.findByUserIdOrderByCreatedAtDesc("user-1"))
                .thenReturn(List.of(recentTest, oldTest));

        PagedResponse<ReadingTestResponse> response = readingTestService.listTestsForUser(
                "user-1",
                null,
                LocalDate.of(2026, 2, 1),
                LocalDate.of(2026, 4, 1),
                0,
                20
        );

        assertEquals(1, response.getTotalElements());
        assertEquals("recent", response.getContent().get(0).getId());
    }

    @Test
    void completeTest_shouldAcceptNullOrEmptyBookEntryIds() {
        for (List<String> bookEntryIds : java.util.Arrays.asList(null, List.<String>of())) {
            ReadingTest test = ReadingTest.builder()
                    .id("test-1")
                    .userId("user-1")
                    .status(ReadingTestStatus.IN_PROGRESS)
                    .promptWordCount(250)
                    .build();
            when(readingTestRepository.findByIdAndUserId("test-1", "user-1")).thenReturn(Optional.of(test));
            when(readingTestRepository.save(any(ReadingTest.class))).thenAnswer(invocation -> invocation.getArgument(0));

            ReadingTestResponse response = readingTestService.completeTest("user-1", "test-1", 75, bookEntryIds);

            assertEquals(ReadingTestStatus.SUBMITTED, response.getStatus());
            assertEquals(200.0, response.getWordsPerMinute());
            assertTrue(response.getBookPlans().isEmpty());
            assertTrue(response.getSelectedBookEntryIds().isEmpty());
            assertEquals(0.0, response.getTotalEstimatedHours());
            assertEquals(0.0, response.getTotalEstimatedDays());
        }
    }

    @Test
    void applyDailyPlan_shouldSucceedWithoutBookPlans() {
        ReadingTest test = ReadingTest.builder()
                .id("test-1")
                .userId("user-1")
                .status(ReadingTestStatus.SUBMITTED)
                .bookPlans(List.of())
                .build();
        when(readingTestRepository.findByIdAndUserId("test-1", "user-1")).thenReturn(Optional.of(test));
        when(readingTestRepository.save(any(ReadingTest.class))).thenAnswer(invocation -> invocation.getArgument(0));

        ReadingTestResponse response = readingTestService.applyDailyPlan("user-1", "test-1", 45);

        assertEquals(ReadingTestStatus.SCORED, response.getStatus());
        assertEquals(0.0, response.getTotalEstimatedDaysAtDailyReading());
        verify(userService).saveDailyReadingMinutes("user-1", 45);
    }

    @Test
    void completeAndDailyPlan_shouldStoreMutableCollectionsForHibernate() {
        ReadingTest test = ReadingTest.builder()
                .id("test-1")
                .userId("user-1")
                .status(ReadingTestStatus.IN_PROGRESS)
                .promptWordCount(250)
                .build();
        when(readingTestRepository.findByIdAndUserId("test-1", "user-1")).thenReturn(Optional.of(test));
        when(readingTestRepository.save(any(ReadingTest.class))).thenAnswer(invocation -> invocation.getArgument(0));

        // Hibernate clears and refills these lists when saving inside a transaction.
        readingTestService.completeTest("user-1", "test-1", 75, null);
        assertDoesNotThrow(() -> test.getSelectedBookEntryIds().clear());
        assertDoesNotThrow(() -> test.getBookPlans().clear());

        readingTestService.applyDailyPlan("user-1", "test-1", 45);
        assertDoesNotThrow(() -> test.getBookPlans().clear());
    }

    @Test
    void completeTest_shouldSaveNothingWhenABookIsUnknown() {
        ReadingTest test = ReadingTest.builder()
                .id("test-1")
                .userId("user-1")
                .status(ReadingTestStatus.IN_PROGRESS)
                .promptWordCount(250)
                .build();
        when(readingTestRepository.findByIdAndUserId("test-1", "user-1")).thenReturn(Optional.of(test));
        when(bookService.getBookForUser("missing", "user-1"))
                .thenThrow(new ResponseStatusException(org.springframework.http.HttpStatus.NOT_FOUND, "Book entry not found"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> readingTestService.completeTest("user-1", "test-1", 75, List.of("missing")));

        assertEquals(404, ex.getStatusCode().value());
        assertEquals(ReadingTestStatus.IN_PROGRESS, test.getStatus());
        org.mockito.Mockito.verify(userService, org.mockito.Mockito.never())
                .saveWordsPerMinute(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyDouble());
        org.mockito.Mockito.verify(readingTestRepository, org.mockito.Mockito.never()).save(any());
    }

    @Test
    void completeTest_shouldRejectDurationThatRoundsSpeedToZero() {
        ReadingTest test = ReadingTest.builder()
                .id("test-1")
                .userId("user-1")
                .status(ReadingTestStatus.IN_PROGRESS)
                .promptWordCount(250)
                .build();
        when(readingTestRepository.findByIdAndUserId("test-1", "user-1")).thenReturn(Optional.of(test));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> readingTestService.completeTest("user-1", "test-1", Integer.MAX_VALUE, null));

        assertEquals(400, ex.getStatusCode().value());
        assertEquals(ReadingTestStatus.IN_PROGRESS, test.getStatus());
        verify(userService).assertUserExists("user-1");
        org.mockito.Mockito.verifyNoMoreInteractions(userService);
    }

    @Test
    void wrongStateErrors_shouldCarryTheDocumentedCode() {
        ReadingTest submitted = ReadingTest.builder().status(ReadingTestStatus.SUBMITTED).build();
        ReadingTest inProgress = ReadingTest.builder().status(ReadingTestStatus.IN_PROGRESS).build();
        when(readingTestRepository.findByIdAndUserId("submitted", "user-1")).thenReturn(Optional.of(submitted));
        when(readingTestRepository.findByIdAndUserId("in-progress", "user-1")).thenReturn(Optional.of(inProgress));

        CodedStatusException complete = assertThrows(CodedStatusException.class,
                () -> readingTestService.completeTest("user-1", "submitted", 75, null));
        CodedStatusException dailyPlan = assertThrows(CodedStatusException.class,
                () -> readingTestService.applyDailyPlan("user-1", "in-progress", 45));

        assertEquals(409, complete.getStatusCode().value());
        assertEquals("INVALID_READING_TEST_STATE", complete.getCode());
        assertEquals(409, dailyPlan.getStatusCode().value());
        assertEquals("INVALID_READING_TEST_STATE", dailyPlan.getCode());
    }
}
