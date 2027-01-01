package com.shelflife.service;

import com.shelflife.dto.AuthResponse;
import com.shelflife.dto.PasswordChangeRequest;
import com.shelflife.dto.PasswordResetConfirmRequest;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.ErrorCodes;
import com.shelflife.model.PasswordResetToken;
import com.shelflife.model.User;
import com.shelflife.repository.PasswordResetTokenRepository;
import com.shelflife.repository.RefreshTokenRepository;
import com.shelflife.repository.UserRepository;
import com.shelflife.security.OpaqueTokens;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.core.task.TaskExecutor;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class PasswordServiceTest {

    @Mock
    private UserRepository userRepository;
    @Mock
    private RefreshTokenRepository refreshTokenRepository;
    @Mock
    private PasswordResetTokenRepository resetTokenRepository;
    @Mock
    private CurrentPasswordVerifier currentPasswordVerifier;
    @Mock
    private AuthService authService;
    @Mock
    private PasswordResetMailer mailer;
    @Mock
    private PlatformTransactionManager transactionManager;

    private final PasswordEncoder passwordEncoder = new BCryptPasswordEncoder(4);
    private final User user = User.builder().id("user-1").email("reader@example.com").passwordHash("old").build();

    @Test
    void requestReset_shouldDoNothingBeforeTheBackgroundTaskRuns() {
        when(mailer.isAvailable()).thenReturn(true);
        List<Runnable> tasks = new ArrayList<>();

        service(tasks::add).requestReset("reader@example.com");

        assertEquals(1, tasks.size());
        verifyNoInteractions(userRepository, resetTokenRepository);
    }

    @Test
    void requestReset_shouldStoreOnlyTheHashAndSendTheToken() {
        when(mailer.isAvailable()).thenReturn(true);
        when(userRepository.findByEmailNormalizedForUpdate("reader@example.com")).thenReturn(Optional.of(user));

        service(Runnable::run).requestReset(" Reader@Example.com ");

        ArgumentCaptor<PasswordResetToken> stored = ArgumentCaptor.forClass(PasswordResetToken.class);
        ArgumentCaptor<String> sent = ArgumentCaptor.forClass(String.class);
        verify(resetTokenRepository).save(stored.capture());
        // Only a committed token may be emailed.
        InOrder order = inOrder(transactionManager, mailer);
        order.verify(transactionManager).commit(any());
        order.verify(mailer).sendResetLink(eq("user-1"), eq("reader@example.com"), sent.capture());

        assertEquals("user-1", stored.getValue().getUserId());
        assertEquals(OpaqueTokens.hash(sent.getValue()), stored.getValue().getTokenHash());
        Duration validity = Duration.between(LocalDateTime.now(), stored.getValue().getExpiresAt());
        assertTrue(validity.toSeconds() > 29 * 60 && validity.toSeconds() <= 30 * 60);
    }

    @Test
    void requestReset_shouldNotRevealUnknownAddressesOrFailures() {
        when(mailer.isAvailable()).thenReturn(true);
        when(userRepository.findByEmailNormalizedForUpdate("unknown@example.com")).thenReturn(Optional.empty());
        when(userRepository.findByEmailNormalizedForUpdate("broken@example.com"))
                .thenThrow(new IllegalStateException("database is down"));

        PasswordService service = service(Runnable::run);

        assertDoesNotThrow(() -> service.requestReset("unknown@example.com"));
        assertDoesNotThrow(() -> service.requestReset("broken@example.com"));
        assertDoesNotThrow(() -> service(task -> {
            throw new TaskRejectedException("queue is full");
        }).requestReset("reader@example.com"));
        verify(mailer, never()).sendResetLink(any(), any(), any());
    }

    @Test
    void requestReset_shouldLimitEmailsPerAddressWithoutAnError() {
        when(mailer.isAvailable()).thenReturn(true);
        when(userRepository.findByEmailNormalizedForUpdate("reader@example.com")).thenReturn(Optional.of(user));
        PasswordService service = service(Runnable::run);

        for (int i = 0; i < 4; i++) {
            service.requestReset(i % 2 == 0 ? "reader@example.com" : "READER@example.com");
        }

        verify(mailer, times(2)).sendResetLink(any(), any(), any());
        verify(resetTokenRepository, times(2)).save(any());
    }

    @Test
    void emailWindow_shouldNeverOutlastAToken() {
        assertEquals(30 * 60_000L, emailWindowMillis(0));
        assertEquals(30 * 60_000L, emailWindowMillis(3600));
        assertEquals(60_000L, emailWindowMillis(60));
    }

    @Test
    void requestReset_shouldFailForAnyAddressWhenEmailIsNotConfigured() {
        CodedStatusException ex = assertThrows(CodedStatusException.class,
                () -> service(Runnable::run).requestReset("reader@example.com"));

        assertEquals(503, ex.getStatusCode().value());
        assertEquals("PASSWORD_RESET_UNAVAILABLE", ex.getCode());
        verifyNoInteractions(userRepository);
    }

    @Test
    void confirmReset_shouldSetThePasswordAndRevokeAllTokens() {
        String hash = OpaqueTokens.hash("raw-token");
        when(resetTokenRepository.findUserIdByTokenHash(hash)).thenReturn(Optional.of("user-1"));
        when(userRepository.findByIdForUpdate("user-1")).thenReturn(Optional.of(user));
        when(resetTokenRepository.consume(eq(hash), any())).thenReturn(1);

        service(Runnable::run).confirmReset(new PasswordResetConfirmRequest("raw-token", "new-password"));

        assertTrue(passwordEncoder.matches("new-password", user.getPasswordHash()));
        verify(resetTokenRepository).invalidateForUser("user-1");
        verify(refreshTokenRepository).revokeAllForUser(eq("user-1"), any());
    }

    @Test
    void confirmReset_shouldRejectUnknownTokens() {
        when(resetTokenRepository.findUserIdByTokenHash(any())).thenReturn(Optional.empty());

        assertInvalidToken();
    }

    @Test
    void confirmReset_shouldRejectExpiredOrUsedTokens() {
        when(resetTokenRepository.findUserIdByTokenHash(any())).thenReturn(Optional.of("user-1"));
        when(userRepository.findByIdForUpdate("user-1")).thenReturn(Optional.of(user));
        when(resetTokenRepository.consume(any(), any())).thenReturn(0);

        assertInvalidToken();
        assertEquals("old", user.getPasswordHash());
    }

    @Test
    void changePassword_shouldIssueTheNewPairAfterRevokingTheOldTokens() {
        AuthResponse tokens = AuthResponse.builder().accessToken("access").build();
        when(userRepository.findByIdForUpdate("user-1")).thenReturn(Optional.of(user));
        when(authService.issueTokens(user)).thenReturn(tokens);

        AuthResponse response = service(Runnable::run)
                .changePassword("user-1", new PasswordChangeRequest("old-password", "new-password"));

        assertSame(tokens, response);
        assertTrue(passwordEncoder.matches("new-password", user.getPasswordHash()));
        verify(resetTokenRepository).invalidateForUser("user-1");
        InOrder order = inOrder(currentPasswordVerifier, refreshTokenRepository, authService);
        order.verify(currentPasswordVerifier).verify(user, "old-password");
        order.verify(refreshTokenRepository).revokeAllForUser(eq("user-1"), any());
        order.verify(authService).issueTokens(user);
    }

    @Test
    void changePassword_shouldChangeNothingWhenTheCurrentPasswordIsWrong() {
        when(userRepository.findByIdForUpdate("user-1")).thenReturn(Optional.of(user));
        doThrow(new CodedStatusException(HttpStatus.BAD_REQUEST, ErrorCodes.INVALID_CURRENT_PASSWORD, "Wrong"))
                .when(currentPasswordVerifier).verify(user, "guess");

        assertThrows(CodedStatusException.class, () -> service(Runnable::run)
                .changePassword("user-1", new PasswordChangeRequest("guess", "new-password")));

        assertEquals("old", user.getPasswordHash());
        verifyNoInteractions(refreshTokenRepository, resetTokenRepository, authService);
    }

    private void assertInvalidToken() {
        CodedStatusException ex = assertThrows(CodedStatusException.class, () -> service(Runnable::run)
                .confirmReset(new PasswordResetConfirmRequest("raw-token", "new-password")));
        assertEquals(400, ex.getStatusCode().value());
        assertEquals("INVALID_RESET_TOKEN", ex.getCode());
        verifyNoInteractions(refreshTokenRepository);
    }

    private Object emailWindowMillis(long configuredSeconds) {
        Object limiter = ReflectionTestUtils.getField(service(Runnable::run, configuredSeconds), "emailsPerAddress");
        return ReflectionTestUtils.getField(limiter, "windowMillis");
    }

    private PasswordService service(TaskExecutor executor) {
        return service(executor, 60);
    }

    private PasswordService service(TaskExecutor executor, long emailWindowSeconds) {
        return new PasswordService(userRepository, refreshTokenRepository, resetTokenRepository, passwordEncoder,
                currentPasswordVerifier, authService, mailer, executor,
                new TransactionTemplate(transactionManager), 30, 2, emailWindowSeconds);
    }
}
