package com.shelflife.util;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;

class IsbnsTest {

    @Test
    void parse_shouldNormalize() {
        assertEquals(Optional.of("9780134685991"), Isbns.parse(" 978-0134685991 "));
        assertEquals(Optional.of("080442957X"), Isbns.parse("0-8044-2957-x"));
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", " ", "123", "=\"0134685997\"", "97801346859911", "X804429570"})
    void parse_shouldBeEmptyForAnythingElse(String isbn) {
        assertEquals(Optional.empty(), Isbns.parse(isbn));
    }

    @ParameterizedTest
    @CsvSource({"0134685997,9780134685991", "0132350882,9780132350884", "080442957X,9780804429573"})
    void forms_shouldConvertBothWays(String isbn10, String isbn13) {
        assertEquals(isbn13, Isbns.toIsbn13(isbn10));
        assertEquals(isbn13, Isbns.toIsbn13(isbn13));
        assertEquals(List.of(isbn10, isbn13), Isbns.equivalentForms(isbn10));
        assertEquals(List.of(isbn13, isbn10), Isbns.equivalentForms(isbn13));
    }

    @ParameterizedTest
    @ValueSource(strings = {"0134685990", "9780134685990", "9791034304202"})
    void forms_shouldNotConvertWrongCheckDigitsOrOtherPrefixes(String isbn) {
        assertEquals(isbn, Isbns.toIsbn13(isbn));
        assertEquals(List.of(isbn), Isbns.equivalentForms(isbn));
    }
}
