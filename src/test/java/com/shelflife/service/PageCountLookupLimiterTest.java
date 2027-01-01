package com.shelflife.service;

import com.shelflife.exception.CodedStatusException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class PageCountLookupLimiterTest {

    @Test
    void countLookup_shouldLimitEachUserSeparately() {
        PageCountLookupLimiter limiter = new PageCountLookupLimiter(2, 60);
        limiter.countLookup("user-1");
        limiter.countLookup("user-1");

        CodedStatusException ex = assertThrows(CodedStatusException.class, () -> limiter.countLookup("user-1"));

        assertEquals(429, ex.getStatusCode().value());
        assertEquals("RATE_LIMITED", ex.getCode());
        assertDoesNotThrow(() -> limiter.countLookup("user-2"));
    }
}
