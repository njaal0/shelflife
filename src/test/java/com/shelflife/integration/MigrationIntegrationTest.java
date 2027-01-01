package com.shelflife.integration;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * Runs the real migrations over existing data, in a schema of their own so the other integration
 * tests keep theirs.
 */
@EnabledIfEnvironmentVariable(named = TestDatabase.URL_VARIABLE, matches = ".+")
class MigrationIntegrationTest {

    private static final String SCHEMA = "migration_test";

    private Connection connection;
    private JdbcTemplate jdbc;

    @BeforeEach
    void setUp() throws SQLException {
        connection = TestDatabase.connect();
        jdbc = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
        jdbc.execute("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
        jdbc.execute("CREATE SCHEMA " + SCHEMA);
        connection.setSchema(SCHEMA);
    }

    @AfterEach
    void tearDown() throws SQLException {
        if (connection != null) {
            jdbc.execute("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
            connection.close();
        }
    }

    @Test
    void v4_shouldBackfillReadingEstimatesFromExistingTests() {
        migrateTo("3");
        insertUser("reader");
        insertUser("newcomer");
        insertBook("book-real", "reader", null, "2026-01-01");
        insertBook("book-fallback", "reader", null, "2026-01-01");
        insertBook("book-foreign", "newcomer", null, "2026-01-01");

        insertTest("old", "reader", "SCORED", 150.0, 30, "2026-01-01");
        insertTest("newest-completed", "reader", "SUBMITTED", 220.5, null, "2026-02-01");
        insertTest("newest-planned", "reader", "SCORED", 200.0, 2000, "2026-01-15");
        insertTest("unfinished", "reader", "IN_PROGRESS", null, null, "2026-03-01");

        insertPlan("old", 0, "book-real", 410, false);
        insertPlan("newest-planned", 0, "book-real", 416, false);
        insertPlan("newest-completed", 0, "book-real", 300, true);
        insertPlan("newest-completed", 1, "book-fallback", 300, true);
        insertPlan("newest-completed", 2, "book-foreign", 999, false);

        migrateTo("4");

        assertEquals(220.5, value("SELECT words_per_minute FROM users WHERE id = 'reader'", Double.class));
        assertEquals(1440, value("SELECT daily_reading_minutes FROM users WHERE id = 'reader'", Integer.class));
        assertNull(value("SELECT words_per_minute FROM users WHERE id = 'newcomer'", Double.class));
        assertNull(value("SELECT daily_reading_minutes FROM users WHERE id = 'newcomer'", Integer.class));
        assertEquals(416, pageCount("book-real"));
        assertNull(pageCount("book-fallback"));
        assertNull(pageCount("book-foreign"));
    }

    @Test
    void v5_shouldKeepDuplicateBooksButOnlyOneVolumeId() {
        migrateTo("4");
        insertUser("user-a");
        insertUser("user-b");
        insertBook("newer", "user-a", "g-1", "2026-02-01");
        insertBook("oldest", "user-a", "g-1", "2026-01-01");
        insertBook("undated", "user-a", "g-1", null);
        insertBook("other-volume", "user-a", "g-2", "2026-03-01");
        insertBook("other-user", "user-b", "g-1", "2026-03-01");
        insertBook("blank-1", "user-a", "", "2026-01-01");
        insertBook("blank-2", "user-a", "", "2026-01-02");
        insertBook("none-1", "user-a", null, "2026-01-01");
        insertBook("none-2", "user-a", null, "2026-01-02");
        jdbc.update("UPDATE book_entries SET rating = 4, notes = 'mine' WHERE id = 'newer'");

        migrateTo("5");

        assertEquals(9, value("SELECT COUNT(*) FROM book_entries", Integer.class));
        assertEquals("g-1", googleBookId("oldest"));
        assertNull(googleBookId("newer"));
        assertNull(googleBookId("undated"));
        assertEquals("g-2", googleBookId("other-volume"));
        assertEquals("g-1", googleBookId("other-user"));
        assertEquals("", googleBookId("blank-1"));
        assertEquals("", googleBookId("blank-2"));
        assertEquals(List.of("4 mine"),
                jdbc.queryForList("SELECT rating || ' ' || notes FROM book_entries WHERE id = 'newer'", String.class));

        assertThrows(DuplicateKeyException.class, () -> insertBook("again", "user-a", "g-1", "2026-04-01"));
    }

    @Test
    void v7_shouldMoveBothDatesOfUnstartedBooksToThePlan() {
        migrateTo("6");
        insertUser("reader");
        insertDatedBook("both", "want-to-read", "'2026-01-01'", "'2026-01-10'");
        insertDatedBook("start-only", "want-to-read", "'2026-01-01'", "NULL");
        insertDatedBook("finish-only", "want-to-read", "NULL", "'2026-01-10'");
        insertDatedBook("none", "want-to-read", "NULL", "NULL");

        migrateTo("7");

        assertEquals("plan 2026-01-01 2026-01-10, actual - -", dates("both"));
        assertEquals("plan 2026-01-01 -, actual - -", dates("start-only"));
        assertEquals("plan - 2026-01-10, actual - -", dates("finish-only"));
        assertEquals("plan - -, actual - -", dates("none"));
    }

    @Test
    void v7_shouldKeepThePastStartOfBooksBeingRead() {
        migrateTo("6");
        insertUser("reader");
        insertDatedBook("both", "reading", "'2026-01-01'", "'2026-01-10'");
        insertDatedBook("start-only", "reading", "'2026-01-01'", "NULL");
        insertDatedBook("finish-only", "reading", "NULL", "'2026-01-10'");
        insertDatedBook("none", "reading", "NULL", "NULL");
        insertDatedBook("today", "reading", "CURRENT_DATE", "CURRENT_DATE + 9");
        insertDatedBook("today-further-east", "reading", "CURRENT_DATE + 1", "CURRENT_DATE + 9");
        insertDatedBook("future", "reading", "CURRENT_DATE + 2", "CURRENT_DATE + 9");
        String today = daysFromToday(0);
        String tomorrow = daysFromToday(1);
        String start = daysFromToday(2);
        String finish = daysFromToday(9);

        migrateTo("7");

        assertEquals("plan 2026-01-01 2026-01-10, actual 2026-01-01 -", dates("both"));
        assertEquals("plan 2026-01-01 -, actual 2026-01-01 -", dates("start-only"));
        assertEquals("plan - 2026-01-10, actual - -", dates("finish-only"));
        assertEquals("plan - -, actual - -", dates("none"));
        assertEquals("plan " + today + " " + finish + ", actual " + today + " -", dates("today"));
        assertEquals("plan " + tomorrow + " " + finish + ", actual " + tomorrow + " -", dates("today-further-east"));
        assertEquals("plan " + start + " " + finish + ", actual - -", dates("future"));
    }

    @Test
    void v7_shouldLeaveFinishedBooksWithoutFutureDatesAsTheyAre() {
        migrateTo("6");
        insertUser("reader");
        insertDatedBook("both", "finished", "'2026-01-01'", "'2026-01-10'");
        insertDatedBook("finish-only", "finished", "NULL", "'2026-01-10'");
        insertDatedBook("none", "finished", "NULL", "NULL");
        insertDatedBook("today-further-east", "finished", "CURRENT_DATE", "CURRENT_DATE + 1");
        String today = daysFromToday(0);
        String tomorrow = daysFromToday(1);

        migrateTo("7");

        assertEquals("plan - -, actual 2026-01-01 2026-01-10", dates("both"));
        assertEquals("plan - -, actual - 2026-01-10", dates("finish-only"));
        assertEquals("plan - -, actual - -", dates("none"));
        assertEquals("plan - -, actual " + today + " " + tomorrow, dates("today-further-east"));
    }

    @Test
    void v7_shouldMoveTheFutureDatesOfFinishedBooksToThePlan() {
        migrateTo("6");
        insertUser("reader");
        insertDatedBook("finish", "finished", "'2026-01-01'", "CURRENT_DATE + 2");
        insertDatedBook("both", "finished", "CURRENT_DATE + 2", "CURRENT_DATE + 9");
        insertDatedBook("finish-only", "finished", "NULL", "CURRENT_DATE + 9");
        insertDatedBook("start-only", "finished", "CURRENT_DATE + 2", "NULL");
        String soon = daysFromToday(2);
        String later = daysFromToday(9);

        migrateTo("7");

        assertEquals("plan 2026-01-01 " + soon + ", actual 2026-01-01 -", dates("finish"));
        assertEquals("plan " + soon + " " + later + ", actual - -", dates("both"));
        assertEquals("plan - " + later + ", actual - -", dates("finish-only"));
        assertEquals("plan " + soon + " -, actual - -", dates("start-only"));
    }

    @Test
    void v7_shouldAddAnEmptyCurrentPageThatCannotBeNegative() {
        migrateTo("6");
        insertUser("reader");
        insertDatedBook("book", "reading", "NULL", "NULL");

        migrateTo("7");

        assertNull(value("SELECT current_page FROM book_entries", Integer.class));
        assertEquals(1, jdbc.update("UPDATE book_entries SET current_page = 0"));
        assertThrows(DataIntegrityViolationException.class,
                () -> jdbc.update("UPDATE book_entries SET current_page = -1"));
    }

    /**
     * @param startedAt SQL expression
     * @param finishedAt SQL expression
     */
    private void insertDatedBook(String id, String shelf, String startedAt, String finishedAt) {
        jdbc.update("INSERT INTO book_entries (id, user_id, title, shelf, started_at, finished_at) "
                + "VALUES (?, 'reader', 'Title', ?, " + startedAt + ", " + finishedAt + ")", id, shelf);
    }

    private String daysFromToday(int days) {
        return value("SELECT (CURRENT_DATE + " + days + ")::text", String.class);
    }

    private String dates(String bookId) {
        return value("SELECT format('plan %s %s, actual %s %s', COALESCE(planned_start::text, '-'), "
                + "COALESCE(planned_finish::text, '-'), COALESCE(started_at::text, '-'), COALESCE(finished_at::text, '-')) "
                + "FROM book_entries WHERE id = '" + bookId + "'", String.class);
    }

    private void migrateTo(String version) {
        Flyway.configure()
                .dataSource(TestDatabase.url(), TestDatabase.username(), TestDatabase.password())
                .schemas(SCHEMA)
                .target(version)
                .load()
                .migrate();
    }

    private void insertUser(String id) {
        jdbc.update("INSERT INTO users (id) VALUES (?)", id);
    }

    private void insertBook(String id, String userId, String googleBookId, String createdAt) {
        jdbc.update("INSERT INTO book_entries (id, user_id, google_book_id, title, shelf, created_at) "
                + "VALUES (?, ?, ?, 'Title', 'reading', ?::timestamp)", id, userId, googleBookId, createdAt);
    }

    private void insertTest(String id, String userId, String status, Double wordsPerMinute,
                            Integer dailyReadingMinutes, String createdAt) {
        jdbc.update("INSERT INTO reading_tests (id, user_id, status, words_per_minute, daily_reading_minutes, created_at) "
                + "VALUES (?, ?, ?, ?, ?, ?::timestamp)",
                id, userId, status, wordsPerMinute, dailyReadingMinutes, createdAt);
    }

    private void insertPlan(String testId, int index, String bookId, int pageCount, boolean estimate) {
        jdbc.update("INSERT INTO reading_test_book_plans (reading_test_id, idx, book_entry_id, page_count, is_page_count_estimate) "
                + "VALUES (?, ?, ?, ?, ?)", testId, index, bookId, pageCount, estimate);
    }

    private Integer pageCount(String bookId) {
        return value("SELECT page_count FROM book_entries WHERE id = '" + bookId + "'", Integer.class);
    }

    private String googleBookId(String bookId) {
        return value("SELECT google_book_id FROM book_entries WHERE id = '" + bookId + "'", String.class);
    }

    private <T> T value(String sql, Class<T> type) {
        return jdbc.queryForObject(sql, type);
    }
}
