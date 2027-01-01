package com.shelflife.service;

import com.shelflife.exception.CodedStatusException;
import org.junit.jupiter.api.Test;

import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.fail;

class BookImportLimiterTest {

    private static final Supplier<String> NEVER = () -> fail("must not run");

    @Test
    void run_shouldRefuseASecondImportOfTheSameUserWithoutCountingIt() {
        BookImportLimiter limiter = new BookImportLimiter(2, 60);

        String result = limiter.run("user-1", () -> {
            for (int i = 0; i < 5; i++) {
                assertRefused(409, "IMPORT_IN_PROGRESS", limiter);
            }
            return limiter.run("user-2", () -> "other user");
        });

        assertEquals("other user", result);
        assertEquals("next", limiter.run("user-1", () -> "next"));
    }

    @Test
    void run_shouldLimitEachUserSeparately() {
        BookImportLimiter limiter = new BookImportLimiter(1, 60);
        limiter.run("user-1", () -> "first");

        assertRefused(429, "RATE_LIMITED", limiter);
        assertRefused(429, "RATE_LIMITED", limiter);

        assertEquals("first", limiter.run("user-2", () -> "first"));
    }

    @Test
    void run_shouldAllowTheNextImportAfterAFailedOne() {
        BookImportLimiter limiter = new BookImportLimiter(2, 60);

        assertThrows(IllegalStateException.class, () -> limiter.run("user-1", () -> {
            throw new IllegalStateException();
        }));

        assertEquals("next", limiter.run("user-1", () -> "next"));
    }

    private static void assertRefused(int status, String code, BookImportLimiter limiter) {
        CodedStatusException ex = assertThrows(CodedStatusException.class, () -> limiter.run("user-1", NEVER));
        assertEquals(status, ex.getStatusCode().value());
        assertEquals(code, ex.getCode());
    }
}
