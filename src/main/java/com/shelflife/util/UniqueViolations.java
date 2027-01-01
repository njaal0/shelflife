package com.shelflife.util;

import org.springframework.core.NestedExceptionUtils;
import org.springframework.dao.DataIntegrityViolationException;

import java.sql.SQLException;

/**
 * Tells unique-index violations, which overlapping requests can cause, from other integrity errors
 * such as a value too long for its column.
 */
public final class UniqueViolations {

    private static final String UNIQUE_VIOLATION_SQL_STATE = "23505";

    private UniqueViolations() {
    }

    /**
     * Checks whether a database error was caused by a unique index.
     *
     * @param ex database error
     * @return true for a unique-index violation
     */
    public static boolean isUniqueViolation(DataIntegrityViolationException ex) {
        return NestedExceptionUtils.getMostSpecificCause(ex) instanceof SQLException sqlException
                && UNIQUE_VIOLATION_SQL_STATE.equals(sqlException.getSQLState());
    }
}
