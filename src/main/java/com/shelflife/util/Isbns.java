package com.shelflife.util;

import java.util.List;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * Parses ISBNs and relates the two ways of writing the same one: every ISBN-10 also exists as an
 * ISBN-13 starting with 978.
 */
public final class Isbns {

    private static final Pattern ISBN_10_PATTERN = Pattern.compile("^[0-9]{9}[0-9Xx]$");
    private static final Pattern ISBN_13_PATTERN = Pattern.compile("^[0-9]{13}$");
    private static final String ISBN_10_PREFIX = "978";

    private Isbns() {
    }

    /**
     * Removes spaces and hyphens from an ISBN and checks its format, though not its check digit.
     *
     * @param isbn ISBN as entered; may be null
     * @return normalized ISBN, or empty when it is missing or not an ISBN
     */
    public static Optional<String> parse(String isbn) {
        if (isbn == null) {
            return Optional.empty();
        }
        String cleaned = isbn.replaceAll("[\\s-]", "").toUpperCase();
        return ISBN_10_PATTERN.matcher(cleaned).matches() || ISBN_13_PATTERN.matcher(cleaned).matches()
                ? Optional.of(cleaned)
                : Optional.empty();
    }

    /**
     * Returns the ISBN-13 form of an ISBN, so that both forms can be compared.
     *
     * @param isbn normalized ISBN
     * @return ISBN-13 form; the same value for an ISBN-13, or when the check digit is wrong, because
     *         converting would hide the mistake and could match a different book
     */
    public static String toIsbn13(String isbn) {
        if (isbn.length() != 10 || checkDigit10(isbn) != isbn.charAt(9)) {
            return isbn;
        }
        String digits = ISBN_10_PREFIX + isbn.substring(0, 9);
        return digits + checkDigit13(digits);
    }

    /**
     * Returns every way the same ISBN can be stored.
     *
     * @param isbn normalized ISBN
     * @return the ISBN itself, followed by its other form if it has one
     */
    public static List<String> equivalentForms(String isbn) {
        String other = isbn.length() == 10 ? toIsbn13(isbn) : toIsbn10(isbn);
        return other.equals(isbn) ? List.of(isbn) : List.of(isbn, other);
    }

    private static String toIsbn10(String isbn) {
        if (!isbn.startsWith(ISBN_10_PREFIX) || checkDigit13(isbn) != isbn.charAt(12)) {
            return isbn;
        }
        String digits = isbn.substring(3, 12);
        return digits + checkDigit10(digits);
    }

    private static char checkDigit10(String digits) {
        int sum = 0;
        for (int i = 0; i < 9; i++) {
            sum += (10 - i) * (digits.charAt(i) - '0');
        }
        int check = (11 - sum % 11) % 11;
        return check == 10 ? 'X' : (char) ('0' + check);
    }

    private static char checkDigit13(String digits) {
        int sum = 0;
        for (int i = 0; i < 12; i++) {
            sum += (i % 2 == 0 ? 1 : 3) * (digits.charAt(i) - '0');
        }
        return (char) ('0' + (10 - sum % 10) % 10);
    }
}
