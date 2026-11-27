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
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.HexFormat;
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
        userRepository.save(user);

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

        user.setLastLoginAt(LocalDateTime.now());
        userRepository.save(user);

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
        RefreshToken stored = refreshTokenRepository.findByTokenHash(hash(rawRefreshToken))
                .orElseThrow(InvalidRefreshTokenException::new);

        if (stored.getRevokedAt() != null || stored.getExpiresAt().isBefore(LocalDateTime.now())) {
            throw new InvalidRefreshTokenException();
        }

        stored.setRevokedAt(LocalDateTime.now());
        refreshTokenRepository.save(stored);

        User user = userRepository.findById(stored.getUserId())
                .orElseThrow(InvalidRefreshTokenException::new);

        return issueTokens(user);
    }

    /**
     * Revokes a refresh token so it can no longer be used to mint access tokens.
     *
     * @param rawRefreshToken the refresh token to revoke
     */
    @Transactional
    public void logout(String rawRefreshToken) {
        refreshTokenRepository.findByTokenHash(hash(rawRefreshToken))
                .ifPresent(stored -> {
                    stored.setRevokedAt(LocalDateTime.now());
                    refreshTokenRepository.save(stored);
                });
    }

    private AuthResponse issueTokens(User user) {
        String accessToken = jwtService.generateAccessToken(user.getId());
        String rawRefreshToken = generateOpaqueToken();

        RefreshToken refreshToken = RefreshToken.builder()
                .id(UUID.randomUUID().toString())
                .userId(user.getId())
                .tokenHash(hash(rawRefreshToken))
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

    private String generateOpaqueToken() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private String hash(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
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
