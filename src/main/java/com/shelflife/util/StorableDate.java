package com.shelflife.util;

import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import java.time.LocalDate;

/**
 * Requires a year from 1 to 9999. Java accepts years that Postgres cannot store, and years outside
 * this range are not written as {@code YYYY-MM-DD}. Null is valid.
 */
@Documented
@Constraint(validatedBy = StorableDate.Validator.class)
@Target(ElementType.FIELD)
@Retention(RetentionPolicy.RUNTIME)
public @interface StorableDate {

    /**
     * Returns the message for an invalid date.
     *
     * @return message shown to the client
     */
    String message() default "Dates must be between the years 1 and 9999";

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

    /**
     * Checks the year of a date.
     */
    class Validator implements ConstraintValidator<StorableDate, LocalDate> {

        @Override
        public boolean isValid(LocalDate date, ConstraintValidatorContext context) {
            return date == null || (date.getYear() >= 1 && date.getYear() <= 9999);
        }
    }
}
