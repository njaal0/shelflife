package com.shelflife.service;

import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.ErrorCodes;
import com.shelflife.security.SlidingWindowRateLimiter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * Limits how many page counts each user can look up, so that nobody uses up the Google Books quota
 * everyone shares.
 */
@Component
public class PageCountLookupLimiter {

    private final SlidingWindowRateLimiter lookups;

    /**
     * Creates a limiter.
     *
     * @param maxAttempts lookups allowed per user within the window
     * @param windowSeconds window length in seconds
     */
    public PageCountLookupLimiter(
            @Value("${app.rate-limit.page-count-lookup.max-attempts:60}") int maxAttempts,
            @Value("${app.rate-limit.page-count-lookup.window-seconds:3600}") long windowSeconds) {
        this.lookups = new SlidingWindowRateLimiter(maxAttempts, windowSeconds);
    }

    /**
     * Counts a lookup if the user has any left, for callers that can do without one.
     *
     * @param userId authenticated principal identifier
     * @return false when the user has reached the limit
     */
    public boolean tryCountLookup(String userId) {
        return lookups.tryAcquire(userId);
    }

    /**
     * Counts a lookup, and rejects the request when the user has reached the limit.
     *
     * @param userId authenticated principal identifier
     */
    public void countLookup(String userId) {
        if (!tryCountLookup(userId)) {
            throw new CodedStatusException(HttpStatus.TOO_MANY_REQUESTS, ErrorCodes.RATE_LIMITED,
                    "Too many requests. Please try again later.");
        }
    }
}
