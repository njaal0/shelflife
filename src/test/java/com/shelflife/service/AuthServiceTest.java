package com.shelflife.service;

import com.shelflife.dto.AuthResponse;
import com.shelflife.dto.LoginRequest;
import com.shelflife.dto.RegisterRequest;
import com.shelflife.exception.DuplicateEmailException;
import com.shelflife.exception.InvalidCredentialsException;
import com.shelflife.exception.InvalidRefreshTokenException;
import com.shelflife.model.RefreshToken;
import com.shelflife.model.User;
import com.shelflife.repository.RefreshTokenRepository;
import com.shelflife.repository.UserRepository;
import com.shelflife.security.JwtService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AuthServiceTest {

    private static final String SECRET = "a-sufficiently-long-jwt-signing-secret-32+";

    @Mock
    private UserRepository userRepository;

    @Mock
    private RefreshTokenRepository refreshTokenRepository;

    private final PasswordEncoder passwordEncoder = new BCryptPasswordEncoder();
    private final JwtService jwtService = new JwtService(SECRET, 60);

    private AuthService authService() {
        return new AuthService(userRepository, refreshTokenRepository, passwordEncoder, jwtService, 30);
    }

    @Test
    void register_shouldCreateUserAndIssueTokens() {
        when(userRepository.findByEmailNormalized("new@example.com")).thenReturn(Optional.empty());
        when(userRepository.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(refreshTokenRepository.save(any(RefreshToken.class))).thenAnswer(invocation -> invocation.getArgument(0));

        RegisterRequest request = RegisterRequest.builder()
                .email("New@Example.com")
                .password("correct-password")
                .displayName("New User")
                .build();

        AuthResponse response = authService().register(request);

        ArgumentCaptor<User> captor = ArgumentCaptor.forClass(User.class);
        verify(userRepository).save(captor.capture());
        User saved = captor.getValue();

        assertEquals("new@example.com", saved.getEmail());
        assertEquals("New User", saved.getDisplayName());
        assertNotEquals("correct-password", saved.getPasswordHash());
        assertEquals("Bearer", response.getTokenType());
        assertEquals(jwtService.parseSubject(response.getAccessToken()), saved.getId());
    }

    @Test
    void register_shouldRejectDuplicateEmail() {
        when(userRepository.findByEmailNormalized("taken@example.com"))
                .thenReturn(Optional.of(User.builder().id("existing").build()));

        RegisterRequest request = RegisterRequest.builder()
                .email("taken@example.com")
                .password("correct-password")
                .build();

        assertThrows(DuplicateEmailException.class, () -> authService().register(request));
    }

    @Test
    void login_shouldIssueTokensForCorrectPassword() {
        User user = User.builder()
                .id("user-1")
                .email("u1@example.com")
                .emailNormalized("u1@example.com")
                .passwordHash(passwordEncoder.encode("correct-password"))
                .build();

        when(userRepository.findByEmailNormalized("u1@example.com")).thenReturn(Optional.of(user));
        when(userRepository.updateLastLoginAt(eq("user-1"), eq(user.getPasswordHash()), any())).thenReturn(1);
        when(refreshTokenRepository.save(any(RefreshToken.class))).thenAnswer(invocation -> invocation.getArgument(0));

        LoginRequest request = LoginRequest.builder()
                .email("u1@example.com")
                .password("correct-password")
                .build();

        AuthResponse response = authService().login(request);

        assertEquals("user-1", jwtService.parseSubject(response.getAccessToken()));
        verify(userRepository).updateLastLoginAt(eq("user-1"), eq(user.getPasswordHash()), any());
        verify(userRepository, never()).save(any());
    }

    @Test
    void login_shouldFailWhenThePasswordChangedAfterItWasChecked() {
        User user = User.builder()
                .id("user-1")
                .passwordHash(passwordEncoder.encode("correct-password"))
                .build();
        when(userRepository.findByEmailNormalized("u1@example.com")).thenReturn(Optional.of(user));
        when(userRepository.updateLastLoginAt(any(), any(), any())).thenReturn(0);

        assertThrows(InvalidCredentialsException.class, () -> authService().login(
                LoginRequest.builder().email("u1@example.com").password("correct-password").build()));

        verify(refreshTokenRepository, never()).save(any());
    }

    @Test
    void register_shouldReportUniqueViolationAsDuplicateEmail() {
        doThrow(new DataIntegrityViolationException("duplicate key", new SQLException("duplicate key", "23505")))
                .when(userRepository).flush();

        assertThrows(DuplicateEmailException.class, () -> authService().register(
                RegisterRequest.builder().email("new@example.com").password("correct-password").build()));
    }

    @Test
    void register_shouldNotReportOtherViolationsAsDuplicateEmail() {
        doThrow(new DataIntegrityViolationException("too long", new SQLException("value too long", "22001")))
                .when(userRepository).flush();

        assertThrows(DataIntegrityViolationException.class, () -> authService().register(
                RegisterRequest.builder().email("new@example.com").password("correct-password").build()));
    }

    @Test
    void login_shouldRejectWrongPassword() {
        User user = User.builder()
                .id("user-1")
                .emailNormalized("u1@example.com")
                .passwordHash(passwordEncoder.encode("correct-password"))
                .build();

        when(userRepository.findByEmailNormalized("u1@example.com")).thenReturn(Optional.of(user));

        LoginRequest request = LoginRequest.builder()
                .email("u1@example.com")
                .password("wrong-password")
                .build();

        assertThrows(InvalidCredentialsException.class, () -> authService().login(request));
    }

    @Test
    void login_shouldRejectUnknownEmail() {
        when(userRepository.findByEmailNormalized("missing@example.com")).thenReturn(Optional.empty());

        LoginRequest request = LoginRequest.builder()
                .email("missing@example.com")
                .password("anything")
                .build();

        assertThrows(InvalidCredentialsException.class, () -> authService().login(request));
    }

    @Test
    void refresh_shouldRotateTokenAndIssueNewPair() {
        RefreshToken stored = RefreshToken.builder()
                .id("rt-1")
                .userId("user-1")
                .tokenHash(sha256Hex("raw-refresh-token"))
                .expiresAt(LocalDateTime.now().plusDays(1))
                .build();

        when(refreshTokenRepository.findByTokenHash(sha256Hex("raw-refresh-token")))
                .thenReturn(Optional.of(stored));
        when(userRepository.findByIdForUpdate("user-1")).thenReturn(Optional.of(User.builder().id("user-1").build()));
        when(refreshTokenRepository.revokeIfActive(eq("rt-1"), any())).thenReturn(1);
        when(refreshTokenRepository.save(any(RefreshToken.class))).thenAnswer(invocation -> invocation.getArgument(0));

        AuthResponse response = authService().refresh("raw-refresh-token");

        assertEquals("user-1", jwtService.parseSubject(response.getAccessToken()));
        verify(refreshTokenRepository).revokeIfActive(eq("rt-1"), any());
    }

    @Test
    void refresh_shouldRejectTokenRevokedSinceItWasRead() {
        RefreshToken stored = RefreshToken.builder()
                .id("rt-1").userId("user-1").expiresAt(LocalDateTime.now().plusDays(1)).build();
        when(refreshTokenRepository.findByTokenHash(any())).thenReturn(Optional.of(stored));
        when(userRepository.findByIdForUpdate("user-1")).thenReturn(Optional.of(User.builder().id("user-1").build()));
        when(refreshTokenRepository.revokeIfActive(eq("rt-1"), any())).thenReturn(0);

        assertThrows(InvalidRefreshTokenException.class, () -> authService().refresh("raw-refresh-token"));

        verify(refreshTokenRepository, never()).save(any());
    }

    @Test
    void refresh_shouldRejectUnknownToken() {
        when(refreshTokenRepository.findByTokenHash(any())).thenReturn(Optional.empty());

        assertThrows(InvalidRefreshTokenException.class, () -> authService().refresh("unknown-token"));
    }

    @Test
    void refresh_shouldRejectExpiredToken() {
        RefreshToken expired = RefreshToken.builder()
                .id("rt-1")
                .userId("user-1")
                .tokenHash(sha256Hex("expired-token"))
                .expiresAt(LocalDateTime.now().minusDays(1))
                .build();

        when(refreshTokenRepository.findByTokenHash(sha256Hex("expired-token")))
                .thenReturn(Optional.of(expired));

        assertThrows(InvalidRefreshTokenException.class, () -> authService().refresh("expired-token"));
    }

    @Test
    void refresh_shouldRejectAlreadyRevokedToken() {
        RefreshToken revoked = RefreshToken.builder()
                .id("rt-1")
                .userId("user-1")
                .tokenHash(sha256Hex("revoked-token"))
                .expiresAt(LocalDateTime.now().plusDays(1))
                .revokedAt(LocalDateTime.now().minusMinutes(1))
                .build();

        when(refreshTokenRepository.findByTokenHash(sha256Hex("revoked-token")))
                .thenReturn(Optional.of(revoked));

        assertThrows(InvalidRefreshTokenException.class, () -> authService().refresh("revoked-token"));
    }

    @Test
    void logout_shouldRevokeMatchingToken() {
        RefreshToken stored = RefreshToken.builder()
                .id("rt-1")
                .userId("user-1")
                .tokenHash(sha256Hex("raw-refresh-token"))
                .expiresAt(LocalDateTime.now().plusDays(1))
                .build();

        when(refreshTokenRepository.findByTokenHash(sha256Hex("raw-refresh-token")))
                .thenReturn(Optional.of(stored));
        when(refreshTokenRepository.save(any(RefreshToken.class))).thenAnswer(invocation -> invocation.getArgument(0));

        authService().logout("raw-refresh-token");

        ArgumentCaptor<RefreshToken> captor = ArgumentCaptor.forClass(RefreshToken.class);
        verify(refreshTokenRepository).save(captor.capture());
        org.junit.jupiter.api.Assertions.assertNotNull(captor.getValue().getRevokedAt());
    }

    @Test
    void logout_shouldBeANoOpForUnknownToken() {
        when(refreshTokenRepository.findByTokenHash(any())).thenReturn(Optional.empty());

        authService().logout("unknown-token");

        verify(refreshTokenRepository, org.mockito.Mockito.never()).save(any());
    }

    private String sha256Hex(String value) {
        try {
            java.security.MessageDigest digest = java.security.MessageDigest.getInstance("SHA-256");
            return java.util.HexFormat.of().formatHex(digest.digest(value.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
