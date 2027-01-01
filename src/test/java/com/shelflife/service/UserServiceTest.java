package com.shelflife.service;

import com.shelflife.dto.UserResponse;
import com.shelflife.dto.UserUpdateRequest;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.DuplicateEmailException;
import com.shelflife.exception.UserNotFoundException;
import com.shelflife.model.User;
import com.shelflife.repository.BookEntryRepository;
import com.shelflife.repository.PasswordResetTokenRepository;
import com.shelflife.repository.ReadingTestRepository;
import com.shelflife.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.sql.SQLException;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class UserServiceTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private BookEntryRepository bookEntryRepository;

    @Mock
    private ReadingTestRepository readingTestRepository;

    @Mock
    private PasswordResetTokenRepository resetTokenRepository;

    @Mock
    private CurrentPasswordVerifier currentPasswordVerifier;

    @InjectMocks
    private UserService userService;

    @Test
    void updateProfile_shouldRejectDuplicateEmail() {
        User existing = User.builder().id("uid-1").email("old@example.com").build();
        User other = User.builder().id("uid-2").email("taken@example.com").build();

        when(userRepository.findByIdForUpdate("uid-1")).thenReturn(Optional.of(existing));
        when(userRepository.findByEmailNormalized("taken@example.com")).thenReturn(Optional.of(other));

        UserUpdateRequest request = UserUpdateRequest.builder()
                .email("taken@example.com")
                .build();

        assertThrows(DuplicateEmailException.class, () -> userService.updateProfile("uid-1", request));
    }

    @Test
    void updateProfile_shouldNormalizeEmailToLowercase() {
        User existing = User.builder().id("uid-1").email("old@example.com").build();
        when(userRepository.findByIdForUpdate("uid-1")).thenReturn(Optional.of(existing));
        when(userRepository.findByEmailNormalized("new@example.com")).thenReturn(Optional.empty());
        when(userRepository.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

        UserUpdateRequest request = UserUpdateRequest.builder()
                .email("NEW@Example.com")
                .build();

        UserResponse response = userService.updateProfile("uid-1", request);

        assertEquals("new@example.com", response.getEmail());
    }

    @Test
    void deleteAccount_shouldLockTheUserBeforeDeletingAnything() {
        User existing = User.builder().id("uid-1").build();
        when(userRepository.findByIdForUpdate("uid-1")).thenReturn(Optional.of(existing));

        userService.deleteAccount("uid-1");

        InOrder order = inOrder(userRepository, readingTestRepository, bookEntryRepository);
        order.verify(userRepository).findByIdForUpdate("uid-1");
        order.verify(readingTestRepository).deleteByUserId("uid-1");
        order.verify(bookEntryRepository).deleteByUserId("uid-1");
        order.verify(userRepository).delete(existing);
    }

    @Test
    void getProfile_shouldThrowWhenMissing() {
        when(userRepository.findById("missing")).thenReturn(Optional.empty());

        assertThrows(UserNotFoundException.class, () -> userService.getProfile("missing"));
    }

    @Test
    void getProfile_shouldReturnBookCount() {
        User existing = User.builder().id("uid-1").email("u1@example.com").displayName("User One").build();
        when(userRepository.findById("uid-1")).thenReturn(Optional.of(existing));
        when(bookEntryRepository.countByUserId("uid-1")).thenReturn(3L);

        UserResponse response = userService.getProfile("uid-1");

        assertEquals(3L, response.getTotalBooks());
        assertEquals("uid-1", response.getId());
    }

    @Test
    void getProfile_shouldReturnReadingSpeedAndDailyMinutes() {
        User existing = User.builder().id("uid-1").wordsPerMinute(212.5).dailyReadingMinutes(30).build();
        when(userRepository.findById("uid-1")).thenReturn(Optional.of(existing));

        UserResponse response = userService.getProfile("uid-1");

        assertEquals(212.5, response.getWordsPerMinute());
        assertEquals(30, response.getDailyReadingMinutes());
    }

    @Test
    void updateProfile_shouldUpdateDailyReadingMinutes() {
        User existing = User.builder().id("uid-1").dailyReadingMinutes(30).build();
        when(userRepository.findById("uid-1")).thenReturn(Optional.of(existing));
        when(userRepository.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

        UserResponse response = userService.updateProfile("uid-1",
                UserUpdateRequest.builder().dailyReadingMinutes(45).build());

        assertEquals(45, response.getDailyReadingMinutes());
    }

    @Test
    void updateProfile_shouldKeepDailyReadingMinutesWhenOmitted() {
        User existing = User.builder().id("uid-1").dailyReadingMinutes(30).build();
        when(userRepository.findById("uid-1")).thenReturn(Optional.of(existing));
        when(userRepository.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

        UserResponse response = userService.updateProfile("uid-1",
                UserUpdateRequest.builder().displayName("New Name").build());

        assertEquals(30, response.getDailyReadingMinutes());
    }

    @Test
    void updateProfile_shouldRejectBlankEmail() {
        User existing = User.builder().id("uid-1").email("u1@example.com").emailNormalized("u1@example.com").build();
        when(userRepository.findByIdForUpdate("uid-1")).thenReturn(Optional.of(existing));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> userService.updateProfile("uid-1", UserUpdateRequest.builder().email("  ").build()));

        assertEquals(400, ex.getStatusCode().value());
        assertEquals("u1@example.com", existing.getEmail());
        verify(userRepository, never()).save(any());
    }

    @Test
    void updateProfile_shouldCheckTheCurrentPasswordBeforeChangingTheEmail() {
        User existing = User.builder().id("uid-1").email("old@example.com").build();
        when(userRepository.findByIdForUpdate("uid-1")).thenReturn(Optional.of(existing));
        doThrow(new CodedStatusException(HttpStatus.BAD_REQUEST, "INVALID_CURRENT_PASSWORD", "wrong"))
                .when(currentPasswordVerifier).verify(existing, "guess");

        assertThrows(CodedStatusException.class, () -> userService.updateProfile("uid-1",
                UserUpdateRequest.builder().email("new@example.com").currentPassword("guess").build()));

        assertEquals("old@example.com", existing.getEmail());
        verify(userRepository, never()).save(any());
        verifyNoInteractions(resetTokenRepository);
    }

    @Test
    void updateProfile_shouldInvalidateResetTokensWhenTheEmailChanges() {
        User existing = User.builder().id("uid-1").email("old@example.com").build();
        when(userRepository.findByIdForUpdate("uid-1")).thenReturn(Optional.of(existing));
        when(userRepository.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

        userService.updateProfile("uid-1",
                UserUpdateRequest.builder().email("new@example.com").currentPassword("correct").build());

        verify(currentPasswordVerifier).verify(existing, "correct");
        verify(resetTokenRepository).invalidateForUser("uid-1");
    }

    @Test
    void updateProfile_shouldNotNeedThePasswordWhenTheEmailStaysTheSame() {
        User existing = User.builder().id("uid-1").email("u1@example.com").build();
        when(userRepository.findByIdForUpdate("uid-1")).thenReturn(Optional.of(existing));
        when(userRepository.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

        userService.updateProfile("uid-1",
                UserUpdateRequest.builder().email(" U1@Example.com ").displayName("New Name").build());

        assertEquals("New Name", existing.getDisplayName());
        verifyNoInteractions(currentPasswordVerifier, resetTokenRepository);
    }

    @Test
    void updateProfile_shouldReportUniqueViolationAsDuplicateEmail() {
        when(userRepository.findByIdForUpdate("uid-1"))
                .thenReturn(Optional.of(User.builder().id("uid-1").email("old@example.com").build()));
        doThrow(new DataIntegrityViolationException("duplicate key", new SQLException("duplicate key", "23505")))
                .when(userRepository).flush();

        assertThrows(DuplicateEmailException.class, () -> userService.updateProfile("uid-1",
                UserUpdateRequest.builder().email("taken@example.com").currentPassword("correct").build()));
    }

    @Test
    void saveWordsPerMinute_shouldUpdateOnlyTheSpeed() {
        when(userRepository.updateWordsPerMinute(eq("uid-1"), eq(200.0), any())).thenReturn(1);

        userService.saveWordsPerMinute("uid-1", 200.0);

        verify(userRepository, never()).save(any());
    }

    @Test
    void saveDailyReadingMinutes_shouldCapAtMinutesInADay() {
        when(userRepository.updateDailyReadingMinutes(eq("uid-1"), any(), any())).thenReturn(1);

        userService.saveDailyReadingMinutes("uid-1", 45);
        verify(userRepository).updateDailyReadingMinutes(eq("uid-1"), eq(45), any());

        userService.saveDailyReadingMinutes("uid-1", 5000);
        verify(userRepository).updateDailyReadingMinutes(eq("uid-1"), eq(1440), any());
        verify(userRepository, never()).save(any());
    }

    @Test
    void saveReadingValues_shouldThrowWhenUserIsMissing() {
        assertThrows(UserNotFoundException.class, () -> userService.saveWordsPerMinute("missing", 200.0));
        assertThrows(UserNotFoundException.class, () -> userService.saveDailyReadingMinutes("missing", 45));
    }
}
