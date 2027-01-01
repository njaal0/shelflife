package com.shelflife.service;

import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.ErrorCodes;
import com.shelflife.security.SlidingWindowRateLimiter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

/**
 * Lets each user run one import at a time, and a limited number within a window, so that nobody ties
 * up the database connections everyone shares. Kept in memory, per app instance.
 */
@Component
public class BookImportLimiter {

    private final SlidingWindowRateLimiter imports;
    private final Set<String> usersImporting = ConcurrentHashMap.newKeySet();

    /**
     * Creates a limiter.
     *
     * @param maxAttempts imports allowed per user within the window
     * @param windowSeconds window length in seconds
     */
    public BookImportLimiter(
            @Value("${app.rate-limit.import.max-attempts:300}") int maxAttempts,
            @Value("${app.rate-limit.import.window-seconds:3600}") long windowSeconds) {
        this.imports = new SlidingWindowRateLimiter(maxAttempts, windowSeconds);
    }

    /**
     * Runs an import, unless the user has one running or has reached the limit.
     *
     * <p>A second import is refused rather than made to wait, which would hold on to a request
     * thread. It does not count towards the limit, so trying again is free. Call this without a
     * transaction or connection, so that refused imports never take one.
     *
     * @param userId authenticated principal identifier
     * @param action the import
     * @param <T> type of the result
     * @return result of the import
     */
    public <T> T run(String userId, Supplier<T> action) {
        if (!usersImporting.add(userId)) {
            throw new CodedStatusException(HttpStatus.CONFLICT, ErrorCodes.IMPORT_IN_PROGRESS,
                    "Another import is still running. Please try again in a moment.");
        }
        try {
            if (!imports.tryAcquire(userId)) {
                throw new CodedStatusException(HttpStatus.TOO_MANY_REQUESTS, ErrorCodes.RATE_LIMITED,
                        "Too many requests. Please try again later.");
            }
            return action.get();
        } finally {
            usersImporting.remove(userId);
        }
    }
}
