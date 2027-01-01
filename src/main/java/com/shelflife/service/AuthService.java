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
import com.shelflife.security.OpaqueTokens;
import com.shelflife.util.UniqueViolations;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Locale;
import java.util.UUID;

/**
 * Handles registration, login, access-token refresh, and logout.
 *
 * <p>Access tokens are short-lived, stateless JWTs ({@link JwtService}). Refresh tokens are
 * opaque random values; only their SHA-256 hash is persisted, so a leaked database dump
 * cannot be replayed, and {@link #refresh} rotates each one on use (single-use).
 */
@Service
public class AuthService {

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final long refreshTokenTtlDays;

    public AuthService(UserRepository userRepository,
                       RefreshTokenRepository refreshTokenRepository,
                       PasswordEncoder passwordEncoder,
                       JwtService jwtService,
                       @Value("${jwt.refresh-token-ttl-days:30}") long refreshTokenTtlDays) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.refreshTokenTtlDays = refreshTokenTtlDays;
    }

    /**
     * Creates a new account and immediately issues a token pair.
     *
     * @param request email, password, and optional display name
     * @return newly issued access/refresh tokens
     */
    @Transactional
    public AuthResponse register(RegisterRequest request) {
        String normalizedEmail = normalizeEmail(request.getEmail());
        userRepository.findByEmailNormalized(normalizedEmail).ifPresent(existing -> {
            throw new DuplicateEmailException();
        });

        LocalDateTime now = LocalDateTime.now();
        User user = User.builder()
                .id(UUID.randomUUID().toString())
                .email(normalizedEmail)
                .emailNormalized(normalizedEmail)
                .passwordHash(passwordEncoder.encode(request.getPassword()))
                .displayName(normalize(request.getDisplayName()))
                .createdAt(now)
                .updatedAt(now)
                .lastLoginAt(now)
                .build();
        try {
            userRepository.save(user);
            userRepository.flush();
        } catch (DataIntegrityViolationException ex) {
            // A concurrent request can take the address after the check above.
            if (UniqueViolations.isUniqueViolation(ex)) {
                throw new DuplicateEmailException();
            }
            throw ex;
        }

        return issueTokens(user);
    }

    /**
     * Verifies credentials and issues a token pair.
     *
     * @param request email and password
     * @return newly issued access/refresh tokens
     */
    @Transactional
    public AuthResponse login(LoginRequest request) {
        String normalizedEmail = normalizeEmail(request.getEmail());
        User user = userRepository.findByEmailNormalized(normalizedEmail)
                .orElseThrow(InvalidCredentialsException::new);

        if (user.getPasswordHash() == null
                || !passwordEncoder.matches(request.getPassword(), user.getPasswordHash())) {
            throw new InvalidCredentialsException();
        }

        // Nothing is updated if the password was changed or reset since it was checked.
        if (userRepository.updateLastLoginAt(user.getId(), user.getPasswordHash(), LocalDateTime.now()) == 0) {
            throw new InvalidCredentialsException();
        }

        return issueTokens(user);
    }

    /**
     * Rotates a refresh token: the presented token is revoked and a new token pair is issued.
     *
     * @param rawRefreshToken the refresh token presented by the client
     * @return newly issued access/refresh tokens
     */
    @Transactional
    public AuthResponse refresh(String rawRefreshToken) {
        RefreshToken stored = refreshTokenRepository.findByTokenHash(OpaqueTokens.hash(rawRefreshToken))
                .orElseThrow(InvalidRefreshTokenException::new);

        if (stored.getRevokedAt() != null || stored.getExpiresAt().isBefore(LocalDateTime.now())) {
            throw new InvalidRefreshTokenException();
        }

        User user = userRepository.findByIdForUpdate(stored.getUserId())
                .orElseThrow(InvalidRefreshTokenException::new);
        // Checked again now that the user is locked: a password change may have revoked it meanwhile.
        if (refreshTokenRepository.revokeIfActive(stored.getId(), LocalDateTime.now()) == 0) {
            throw new InvalidRefreshTokenException();
        }

        return issueTokens(user);
    }

    /**
     * Revokes a refresh token so it can no longer be used to mint access tokens.
     *
     * @param rawRefreshToken the refresh token to revoke
     */
    @Transactional
    public void logout(String rawRefreshToken) {
        refreshTokenRepository.findByTokenHash(OpaqueTokens.hash(rawRefreshToken))
                .ifPresent(stored -> {
                    stored.setRevokedAt(LocalDateTime.now());
                    refreshTokenRepository.save(stored);
                });
    }

    /**
     * Issues a token pair without checking credentials, which is up to the caller.
     *
     * @param user user to sign in
     * @return newly issued access/refresh tokens
     */
    @Transactional
    public AuthResponse issueTokens(User user) {
        String accessToken = jwtService.generateAccessToken(user.getId());
        String rawRefreshToken = OpaqueTokens.generate();

        RefreshToken refreshToken = RefreshToken.builder()
                .id(UUID.randomUUID().toString())
                .userId(user.getId())
                .tokenHash(OpaqueTokens.hash(rawRefreshToken))
                .expiresAt(LocalDateTime.now().plusDays(refreshTokenTtlDays))
                .createdAt(LocalDateTime.now())
                .build();
        refreshTokenRepository.save(refreshToken);

        return AuthResponse.builder()
                .accessToken(accessToken)
                .refreshToken(rawRefreshToken)
                .tokenType("Bearer")
                .expiresInSeconds(jwtService.getAccessTokenTtlSeconds())
                .build();
    }

    private String normalizeEmail(String value) {
        return value.trim().toLowerCase(Locale.ROOT);
    }

    private String normalize(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
