package com.shelflife.exception;

/**
 * Thrown when a refresh token is unknown, expired, or already revoked.
 */
public class InvalidRefreshTokenException extends RuntimeException {

    public InvalidRefreshTokenException() {
        super("Invalid or expired refresh token");
    }
}
