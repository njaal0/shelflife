package com.shelflife.service;

import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.ErrorCodes;
import com.shelflife.model.User;
import com.shelflife.security.SlidingWindowRateLimiter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Checks the current password before sensitive account changes, so that a stolen session alone is
 * not enough for them. Guesses are limited per user across all such changes.
 */
@Component
public class CurrentPasswordVerifier {

    private final PasswordEncoder passwordEncoder;
    private final SlidingWindowRateLimiter guesses;

    /**
     * Creates a verifier.
     *
     * @param passwordEncoder compares passwords with stored hashes
     * @param maxAttempts wrong passwords allowed per user within the window
     * @param windowSeconds window length in seconds
     */
    public CurrentPasswordVerifier(
            PasswordEncoder passwordEncoder,
            @Value("${app.rate-limit.current-password.max-attempts:5}") int maxAttempts,
            @Value("${app.rate-limit.current-password.window-seconds:900}") long windowSeconds) {
        this.passwordEncoder = passwordEncoder;
        this.guesses = new SlidingWindowRateLimiter(maxAttempts, windowSeconds);
    }

    /**
     * Rejects the request unless the password is correct.
     *
     * @param user user whose password to check
     * @param currentPassword password given by the client; null when missing
     */
    public void verify(User user, String currentPassword) {
        if (currentPassword == null || currentPassword.isEmpty()) {
            throw invalidPassword();
        }
        // Counted before the slow comparison, so parallel guesses cannot get past the limit.
        if (!guesses.tryAcquire(user.getId())) {
            throw new CodedStatusException(HttpStatus.TOO_MANY_REQUESTS, ErrorCodes.RATE_LIMITED,
                    "Too many requests. Please try again later.");
        }
        if (user.getPasswordHash() == null || !passwordEncoder.matches(currentPassword, user.getPasswordHash())) {
            throw invalidPassword();
        }
        guesses.reset(user.getId());
    }

    private CodedStatusException invalidPassword() {
        return new CodedStatusException(HttpStatus.BAD_REQUEST, ErrorCodes.INVALID_CURRENT_PASSWORD,
                "Current password is incorrect");
    }
}
