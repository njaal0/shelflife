package com.shelflife.security;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Limits how many attempts each key, such as a client address or a user id, gets within a sliding
 * window. Kept in memory — fine for a single-instance deployment; it would need a shared store
 * (e.g. Redis) to hold across multiple app instances.
 *
 * <p>Memory is bounded by a maximum number of keys. Known keys are never evicted to make room, so
 * flooding the limiter with keys does not reset anyone's count. While it is full, new keys share a
 * fixed number of counters instead: refusing them would let a flood lock out every new client, and
 * letting them through uncounted would switch the limit off. A new key can therefore be refused
 * because of others with the same counter, until idle keys have made room.
 */
public class SlidingWindowRateLimiter {

    private static final int DEFAULT_MAX_KEYS = 50_000;
    private static final int SHARED_COUNTERS = 1_000;

    private final int maxAttempts;
    private final long windowMillis;
    private final int maxKeys;
    // The deques are not thread-safe: only touch them inside the maps' atomic compute methods.
    private final ConcurrentHashMap<String, Deque<Long>> attemptsByKey = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Integer, Deque<Long>> sharedAttempts = new ConcurrentHashMap<>();
    private final AtomicLong lastCleanup = new AtomicLong(System.currentTimeMillis());

    /**
     * Creates a limiter for up to 50,000 keys.
     *
     * @param maxAttempts attempts allowed per key within the window
     * @param windowSeconds window length in seconds
     */
    public SlidingWindowRateLimiter(int maxAttempts, long windowSeconds) {
        this(maxAttempts, windowSeconds, DEFAULT_MAX_KEYS);
    }

    /**
     * Creates a limiter.
     *
     * @param maxAttempts attempts allowed per key within the window
     * @param windowSeconds window length in seconds
     * @param maxKeys keys to count separately; simultaneous requests can exceed it slightly
     */
    public SlidingWindowRateLimiter(int maxAttempts, long windowSeconds, int maxKeys) {
        this.maxAttempts = maxAttempts;
        this.windowMillis = windowSeconds * 1000;
        this.maxKeys = maxKeys;
    }

    /**
     * Records an attempt unless the key has reached the limit.
     *
     * @param key whom or what to count the attempt for
     * @return false when the limit is reached
     */
    public boolean tryAcquire(String key) {
        long now = System.currentTimeMillis();
        removeIdleKeys(now);
        if (attemptsByKey.size() >= maxKeys && !attemptsByKey.containsKey(key)) {
            return tryAcquire(sharedAttempts, Math.floorMod(key.hashCode(), SHARED_COUNTERS), now);
        }
        return tryAcquire(attemptsByKey, key, now);
    }

    /**
     * Forgets the attempts counted for this key alone. Attempts on a shared counter stay.
     *
     * @param key key to start over
     */
    public void reset(String key) {
        attemptsByKey.remove(key);
    }

    private <K> boolean tryAcquire(ConcurrentHashMap<K, Deque<Long>> attemptsByCounter, K counter, long now) {
        AtomicBoolean allowed = new AtomicBoolean();
        attemptsByCounter.compute(counter, (k, existing) -> {
            Deque<Long> attempts = existing == null ? new ArrayDeque<>() : existing;
            removeExpired(attempts, now);
            if (attempts.size() < maxAttempts) {
                attempts.addLast(now);
                allowed.set(true);
            }
            return attempts;
        });
        return allowed.get();
    }

    /**
     * Forgets keys without recent attempts, at most once per window, so the map only holds keys
     * seen within about the last two windows.
     */
    private void removeIdleKeys(long now) {
        long last = lastCleanup.get();
        if (now - last <= windowMillis || !lastCleanup.compareAndSet(last, now)) {
            return;
        }
        for (String key : attemptsByKey.keySet()) {
            attemptsByKey.computeIfPresent(key, (k, attempts) -> {
                removeExpired(attempts, now);
                return attempts.isEmpty() ? null : attempts;
            });
        }
    }

    private void removeExpired(Deque<Long> attempts, long now) {
        while (!attempts.isEmpty() && now - attempts.peekFirst() > windowMillis) {
            attempts.pollFirst();
        }
    }
}
