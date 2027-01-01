package com.shelflife.security;

import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SlidingWindowRateLimiterTest {

    @Test
    void tryAcquire_shouldLimitEachKeySeparately() {
        SlidingWindowRateLimiter limiter = new SlidingWindowRateLimiter(2, 60);

        assertTrue(limiter.tryAcquire("a"));
        assertTrue(limiter.tryAcquire("a"));
        assertFalse(limiter.tryAcquire("a"));
        assertTrue(limiter.tryAcquire("b"));
    }

    @Test
    void reset_shouldStartTheKeyOver() {
        SlidingWindowRateLimiter limiter = new SlidingWindowRateLimiter(1, 60);
        limiter.tryAcquire("a");

        limiter.reset("a");

        assertTrue(limiter.tryAcquire("a"));
    }

    @Test
    void tryAcquire_shouldForgetKeysAfterTheWindow() throws Exception {
        SlidingWindowRateLimiter limiter = new SlidingWindowRateLimiter(1, 0);
        for (int i = 1; i <= 50; i++) {
            limiter.tryAcquire("203.0.113." + i);
        }
        Thread.sleep(20);

        limiter.tryAcquire("198.51.100.1");

        Map<?, ?> tracked = (Map<?, ?>) ReflectionTestUtils.getField(limiter, "attemptsByKey");
        assertEquals(1, tracked.size());
    }

    @Test
    void tryAcquire_shouldKeepCountsWhenFloodedWithKeys() {
        SlidingWindowRateLimiter limiter = new SlidingWindowRateLimiter(1, 60, 10);
        limiter.tryAcquire("attacker");
        for (int i = 0; i < 5_000; i++) {
            limiter.tryAcquire("flood-" + i);
        }

        assertFalse(limiter.tryAcquire("attacker"));
        assertEquals(10, size(limiter, "attemptsByKey"));
        assertTrue(size(limiter, "sharedAttempts") <= 1_000);
    }

    @Test
    void tryAcquire_shouldStillLimitNewKeysWhenFull() {
        SlidingWindowRateLimiter limiter = new SlidingWindowRateLimiter(2, 60, 1);
        limiter.tryAcquire("first");

        assertTrue(limiter.tryAcquire("new"));
        assertTrue(limiter.tryAcquire("new"));
        assertFalse(limiter.tryAcquire("new"));
        assertTrue(limiter.tryAcquire("other"));
        assertTrue(limiter.tryAcquire("first"));
    }

    @Test
    void reset_shouldNotStartASharedCounterOver() {
        SlidingWindowRateLimiter limiter = new SlidingWindowRateLimiter(1, 60, 1);
        limiter.tryAcquire("first");
        limiter.tryAcquire("new");

        limiter.reset("new");

        assertFalse(limiter.tryAcquire("new"));
    }

    private int size(SlidingWindowRateLimiter limiter, String field) {
        return ((Map<?, ?>) ReflectionTestUtils.getField(limiter, field)).size();
    }
}
