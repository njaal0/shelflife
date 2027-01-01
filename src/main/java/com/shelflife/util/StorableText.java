package com.shelflife.util;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;
import jakarta.validation.ReportAsSingleViolation;
import jakarta.validation.constraints.Pattern;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Requires text without NUL characters, the only ones Postgres cannot store. Needed on all text that
 * reaches the database, also in queries. Null is valid.
 */
@Documented
@Constraint(validatedBy = {})
@Pattern(regexp = "[^\\x00]*")
@ReportAsSingleViolation
@Target({ElementType.FIELD, ElementType.TYPE_USE})
@Retention(RetentionPolicy.RUNTIME)
public @interface StorableText {

    /**
     * Returns the message for invalid text.
     *
     * @return message shown to the client
     */
    String message() default "Text must not contain NUL characters";

    /**
     * Returns the validation groups.
     *
     * @return groups; none by default
     */
    Class<?>[] groups() default {};

    /**
     * Returns the payload for clients of the validation API.
     *
     * @return payload; none by default
     */
    Class<? extends Payload>[] payload() default {};
}
