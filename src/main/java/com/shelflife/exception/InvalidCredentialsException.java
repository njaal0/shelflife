package com.shelflife.exception;

/**
 * Thrown when a login attempt's email/password combination does not match a user.
 */
public class InvalidCredentialsException extends RuntimeException {

    public InvalidCredentialsException() {
        super("Invalid email or password");
    }
}
