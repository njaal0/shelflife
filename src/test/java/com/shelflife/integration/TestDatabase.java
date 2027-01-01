package com.shelflife.integration;

import org.springframework.jdbc.core.JdbcTemplate;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Connection settings for integration tests against a real Postgres.
 *
 * <p>The tests delete data, so every access goes through a check that the database name ends in
 * {@code _test}. Only the {@code TEST_DATABASE_*} variables are read, never {@code DATABASE_URL}.
 * The username and password default to {@value #DEFAULT_CREDENTIAL}.
 */
final class TestDatabase {

    static final String URL_VARIABLE = "TEST_DATABASE_URL";

    /** User and password in the README, CI and application.yml. */
    static final String DEFAULT_CREDENTIAL = "shelflife";

    private static final Pattern JDBC_URL = Pattern.compile("jdbc:postgresql://[^/?]+/([^/?]+)(\\?.*)?");

    private TestDatabase() {
    }

    static String url() {
        String url = System.getenv(URL_VARIABLE);
        requireTestDatabaseUrl(url);
        return url;
    }

    static String username() {
        return orDefault(System.getenv("TEST_DATABASE_USERNAME"));
    }

    static String password() {
        return orDefault(System.getenv("TEST_DATABASE_PASSWORD"));
    }

    static String orDefault(String credential) {
        return credential == null ? DEFAULT_CREDENTIAL : credential;
    }

    /**
     * Opens a connection after checking both the URL and the database it actually leads to.
     */
    static Connection connect() throws SQLException {
        Connection connection = DriverManager.getConnection(url(), username(), password());
        try {
            requireTestDatabase(connection);
            return connection;
        } catch (SQLException | RuntimeException ex) {
            connection.close();
            throw ex;
        }
    }

    static void requireTestDatabaseUrl(String url) {
        Matcher matcher = JDBC_URL.matcher(url == null ? "" : url);
        requireTestName(matcher.matches() ? matcher.group(1) : null);
    }

    static void requireTestDatabase(Connection connection) throws SQLException {
        try (Statement statement = connection.createStatement();
             ResultSet result = statement.executeQuery("SELECT current_database()")) {
            result.next();
            requireTestName(result.getString(1));
        }
    }

    /**
     * Waits until other connections wait for locks, typically ones held by the calling transaction.
     */
    static void awaitBlockedStatements(JdbcTemplate jdbc, int count) {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(30);
        while (jdbc.queryForObject("SELECT COUNT(*) FROM pg_stat_activity "
                + "WHERE datname = current_database() AND wait_event_type = 'Lock'", Integer.class) < count) {
            // Statistics are otherwise frozen for the rest of this transaction.
            jdbc.execute("SELECT pg_stat_clear_snapshot()");
            assertTrue(System.nanoTime() < deadline, "the other statements never had to wait");
            try {
                Thread.sleep(10);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(ex);
            }
        }
    }

    private static void requireTestName(String databaseName) {
        if (databaseName == null || !databaseName.endsWith("_test")) {
            throw new IllegalStateException(URL_VARIABLE
                    + " must be jdbc:postgresql://host:port/name with a name ending in _test, but the name is: "
                    + databaseName);
        }
    }
}
