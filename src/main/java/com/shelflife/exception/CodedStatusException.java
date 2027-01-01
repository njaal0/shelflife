package com.shelflife.exception;

import lombok.Getter;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * A {@link ResponseStatusException} that carries its own API error code, so the code does not
 * depend on the message text.
 */
@Getter
public class CodedStatusException extends ResponseStatusException {

    private final String code;

    /**
     * Creates an exception with an explicit error code.
     *
     * @param status HTTP status to respond with
     * @param code one of {@link ErrorCodes}
     * @param reason message shown to the client
     */
    public CodedStatusException(HttpStatus status, String code, String reason) {
        super(status, reason);
        this.code = code;
    }
}
