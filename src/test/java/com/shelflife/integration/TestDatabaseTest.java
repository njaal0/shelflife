package com.shelflife.integration;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class TestDatabaseTest {

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {
            "",
            "jdbc:postgresql://localhost:5432/shelflife",
            "jdbc:postgresql://localhost:5432/",
            "jdbc:postgresql:shelflife_test",
            "jdbc:postgresql://localhost:5432/shelflife?ApplicationName=x_test",
            "jdbc:postgresql://localhost:5432/shelflife?x=/y_test"
    })
    void requireTestDatabaseUrl_shouldRefuseOtherDatabases(String url) {
        assertThrows(IllegalStateException.class, () -> TestDatabase.requireTestDatabaseUrl(url));
    }

    @Test
    void requireTestDatabaseUrl_shouldAcceptTestDatabases() {
        assertDoesNotThrow(() -> TestDatabase.requireTestDatabaseUrl("jdbc:postgresql://localhost:5432/shelflife_test"));
        assertDoesNotThrow(() -> TestDatabase.requireTestDatabaseUrl("jdbc:postgresql://db/my_test?sslmode=require"));
    }

    @Test
    void orDefault_shouldOnlyReplaceMissingCredentials() {
        assertEquals("shelflife", TestDatabase.orDefault(null));
        assertEquals("", TestDatabase.orDefault(""));
        assertEquals("me", TestDatabase.orDefault("me"));
    }
}
