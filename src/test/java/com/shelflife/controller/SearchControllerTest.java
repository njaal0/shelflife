package com.shelflife.controller;

import com.shelflife.dto.BookRatingSummaryResponse;
import com.shelflife.dto.BookSearchResult;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.service.BookService;
import com.shelflife.service.GoogleBooksService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SearchControllerTest {

    @Mock
    private GoogleBooksService googleBooksService;

    @Mock
    private BookService bookService;

    @InjectMocks
    private SearchController searchController;

    @Test
    void searchBooks_shouldRejectWhenNoSearchParametersProvided() {
        assertRejectedWithoutSearching(null);
    }

    @Test
    void searchBooks_shouldRejectYearAlone() {
        assertRejectedWithoutSearching("2008");
    }

    private void assertRejectedWithoutSearching(String year) {
        CodedStatusException ex = assertThrows(CodedStatusException.class,
                () -> searchController.searchBooks(null, " ", null, year, null));

        assertEquals(400, ex.getStatusCode().value());
        assertEquals("VALIDATION_ERROR", ex.getCode());
        assertEquals("Search by title, author, publisher, or ISBN. A year can only narrow the results.", ex.getReason());
        verifyNoInteractions(googleBooksService);
    }

    @Test
    void searchBooks_shouldRejectInvalidIsbnFormat() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> searchController.searchBooks(null, null, null, null, "123"));

        assertEquals(400, ex.getStatusCode().value());
        assertEquals("Invalid isbn format. Use ISBN-10 or ISBN-13.", ex.getReason());
    }

    @Test
    void searchBooks_shouldUseIsbnOnlyModeWhenIsbnProvided() {
        List<BookSearchResult> expected = List.of(BookSearchResult.builder().googleBookId("g-1").build());
        when(googleBooksService.searchBooks(null, null, null, null, "9780134685991"))
                .thenReturn(expected);

        List<BookSearchResult> actual = searchController.searchBooks(
                "Some title",
                "Some author",
                "Some publisher",
                "1999",
                "978-0134685991"
        );

        assertEquals(expected, actual);
        verify(googleBooksService).searchBooks(null, null, null, null, "9780134685991");
        verifyNoMoreInteractions(googleBooksService);
    }

    @Test
    void searchBooks_shouldUseStandardModeWhenIsbnMissing() {
        List<BookSearchResult> expected = List.of(BookSearchResult.builder().googleBookId("g-2").build());
        when(googleBooksService.searchBooks("Clean Code", "Martin", null, "2008", null))
                .thenReturn(expected);

        List<BookSearchResult> actual = searchController.searchBooks("Clean Code", "Martin", null, "2008", null);

        assertEquals(expected, actual);
        verify(googleBooksService).searchBooks("Clean Code", "Martin", null, "2008", null);
        verifyNoMoreInteractions(googleBooksService);
    }

    @Test
    void getRatingSummary_shouldDelegateToBookService() {
        BookRatingSummaryResponse expected = BookRatingSummaryResponse.builder()
                .googleBookId("book-1")
                .averageRating(4.3)
                .ratingCount(3)
                .distribution(Map.of(1, 0L, 2, 0L, 3, 0L, 4, 2L, 5, 1L))
                .build();
        when(bookService.getRatingSummary("book-1")).thenReturn(expected);

        BookRatingSummaryResponse actual = searchController.getRatingSummary("book-1");

        assertEquals(expected, actual);
        verify(bookService).getRatingSummary("book-1");
    }
}
