package com.shelflife.service;

import com.shelflife.dto.AuthResponse;
import com.shelflife.dto.PasswordChangeRequest;
import com.shelflife.dto.PasswordResetConfirmRequest;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.ErrorCodes;
import com.shelflife.exception.UserNotFoundException;
import com.shelflife.model.PasswordResetToken;
import com.shelflife.model.User;
import com.shelflife.repository.PasswordResetTokenRepository;
import com.shelflife.repository.RefreshTokenRepository;
import com.shelflife.repository.UserRepository;
import com.shelflife.security.OpaqueTokens;
import com.shelflife.security.SlidingWindowRateLimiter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.task.TaskExecutor;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDateTime;
import java.util.Locale;

/**
 * Handles forgotten and changed passwords.
 *
 * <p>Setting a new password revokes all of the user's refresh tokens. Access tokens are stateless
 * and keep working until they expire.
 *
 * <p>Everything here locks the user row before touching tokens, as do email changes, logins and
 * token refreshes. That way none of them can slip a token past a simultaneous password change.
 */
@Slf4j
@Service
public class PasswordService {

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordResetTokenRepository resetTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final CurrentPasswordVerifier currentPasswordVerifier;
    private final AuthService authService;
    private final PasswordResetMailer mailer;
    private final TaskExecutor executor;
    private final TransactionTemplate transaction;
    private final long tokenTtlMinutes;
    private final SlidingWindowRateLimiter emailsPerAddress;

    /**
     * Creates the service.
     *
     * @param userRepository user storage
     * @param refreshTokenRepository refresh tokens to revoke
     * @param resetTokenRepository outstanding reset tokens
     * @param passwordEncoder hashes new passwords
     * @param currentPasswordVerifier checks the current password
     * @param authService issues a new token pair after a change
     * @param mailer delivers reset links
     * @param executor runs reset requests in the background
     * @param transaction runs the database part of a reset request
     * @param tokenTtlMinutes how long a reset token is valid
     * @param maxEmails reset emails allowed per address within the window
     * @param emailWindowSeconds window length in seconds; 0 for the lifetime of a token, which is
     *                           also the maximum
     */
    public PasswordService(UserRepository userRepository,
                           RefreshTokenRepository refreshTokenRepository,
                           PasswordResetTokenRepository resetTokenRepository,
                           PasswordEncoder passwordEncoder,
                           CurrentPasswordVerifier currentPasswordVerifier,
                           AuthService authService,
                           PasswordResetMailer mailer,
                           @Qualifier("passwordResetExecutor") TaskExecutor executor,
                           TransactionTemplate transaction,
                           @Value("${app.password-reset.token-ttl-minutes:30}") long tokenTtlMinutes,
                           @Value("${app.rate-limit.reset-email.max-attempts:3}") int maxEmails,
                           @Value("${app.rate-limit.reset-email.window-seconds:0}") long emailWindowSeconds) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.resetTokenRepository = resetTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.currentPasswordVerifier = currentPasswordVerifier;
        this.authService = authService;
        this.mailer = mailer;
        this.executor = executor;
        this.transaction = transaction;
        this.tokenTtlMinutes = tokenTtlMinutes;
        this.emailsPerAddress = new SlidingWindowRateLimiter(maxEmails,
                emailWindow(emailWindowSeconds, tokenTtlMinutes * 60));
    }

    /**
     * Emails a reset link if the address belongs to an account.
     *
     * <p>Returns before looking the address up, so neither the result nor the timing tells whether
     * the account exists.
     *
     * @param email address entered by the client
     */
    public void requestReset(String email) {
        if (!mailer.isAvailable()) {
            throw new CodedStatusException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCodes.PASSWORD_RESET_UNAVAILABLE,
                    "Password reset is not available right now");
        }
        String normalizedEmail = email.trim().toLowerCase(Locale.ROOT);
        try {
            executor.execute(() -> createAndSendToken(normalizedEmail));
        } catch (TaskRejectedException ex) {
            // Not reported: existing accounts fill the queue faster, so an error would reveal them.
            log.warn("Dropped a password reset request because too many are waiting");
        }
    }

    /**
     * Sets a new password using a token from a reset email, which also uses up the token.
     *
     * @param request raw reset token and new password
     */
    @Transactional
    public void confirmReset(PasswordResetConfirmRequest request) {
        String tokenHash = OpaqueTokens.hash(request.getToken());
        User user = resetTokenRepository.findUserIdByTokenHash(tokenHash)
                .flatMap(userRepository::findByIdForUpdate)
                .orElseThrow(this::invalidResetToken);
        if (resetTokenRepository.consume(tokenHash, LocalDateTime.now()) == 0) {
            throw invalidResetToken();
        }
        setPassword(user, request.getNewPassword());
    }

    /**
     * Changes the password of a user who knows the current one, ending all other sessions.
     *
     * @param userId authenticated principal identifier
     * @param request current and new password
     * @return new token pair for the session that made the change
     */
    @Transactional
    public AuthResponse changePassword(String userId, PasswordChangeRequest request) {
        User user = userRepository.findByIdForUpdate(userId)
                .orElseThrow(() -> new UserNotFoundException(userId));
        currentPasswordVerifier.verify(user, request.getCurrentPassword());
        setPassword(user, request.getNewPassword());
        return authService.issueTokens(user);
    }

    /**
     * Keeps the window within the lifetime of a token. Otherwise someone could use up an address's
     * emails and leave its owner without a working link until the window ends.
     */
    private static long emailWindow(long configuredSeconds, long tokenTtlSeconds) {
        if (configuredSeconds > tokenTtlSeconds) {
            log.warn("Limiting reset emails per {} seconds instead of the configured {}: "
                    + "the window must not outlast a reset link", tokenTtlSeconds, configuredSeconds);
        }
        return configuredSeconds <= 0 ? tokenTtlSeconds : Math.min(configuredSeconds, tokenTtlSeconds);
    }

    private void createAndSendToken(String normalizedEmail) {
        try {
            String token = OpaqueTokens.generate();
            User user = transaction.execute(status -> storeToken(normalizedEmail, token));
            if (user != null) {
                mailer.sendResetLink(user.getId(), user.getEmail(), token);
            }
        } catch (RuntimeException ex) {
            log.error("Could not handle a password reset request", ex);
        }
    }

    /**
     * Replaces the user's reset token.
     *
     * @return the user to email, or null when there is none or the address has had enough emails
     */
    private User storeToken(String normalizedEmail, String token) {
        User user = userRepository.findByEmailNormalizedForUpdate(normalizedEmail).orElse(null);
        if (user == null) {
            return null;
        }
        if (!emailsPerAddress.tryAcquire(normalizedEmail)) {
            log.info("Skipped a password reset email for user {}: too many were sent", user.getId());
            return null;
        }
        LocalDateTime now = LocalDateTime.now();
        resetTokenRepository.save(PasswordResetToken.builder()
                .userId(user.getId())
                .tokenHash(OpaqueTokens.hash(token))
                .expiresAt(now.plusMinutes(tokenTtlMinutes))
                .createdAt(now)
                .build());
        return user;
    }

    private void setPassword(User user, String newPassword) {
        LocalDateTime now = LocalDateTime.now();
        user.setPasswordHash(passwordEncoder.encode(newPassword));
        user.setUpdatedAt(now);
        userRepository.save(user);
        resetTokenRepository.invalidateForUser(user.getId());
        refreshTokenRepository.revokeAllForUser(user.getId(), now);
    }

    private CodedStatusException invalidResetToken() {
        return new CodedStatusException(HttpStatus.BAD_REQUEST, ErrorCodes.INVALID_RESET_TOKEN,
                "This password reset link is invalid or has expired");
    }
}
