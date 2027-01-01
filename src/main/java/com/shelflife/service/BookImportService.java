package com.shelflife.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonMappingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.shelflife.dto.BookCreateRequest;
import com.shelflife.dto.BookImportItem;
import com.shelflife.dto.BookImportResponse;
import com.shelflife.dto.BookImportResult;
import com.shelflife.exception.UserNotFoundException;
import com.shelflife.model.BookEntry;
import com.shelflife.repository.BookEntryRepository;
import com.shelflife.repository.BookEntryRepository.BookIdentity;
import com.shelflife.repository.UserRepository;
import com.shelflife.util.Isbns;
import com.shelflife.util.UniqueViolations;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validator;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Adds many books at once, such as a library exported from another service. Each book gets its own
 * result, so a book that cannot be saved does not affect the others.
 */
@Service
@RequiredArgsConstructor
public class BookImportService {

    private static final Pattern WHITESPACE = Pattern.compile("\\s+", Pattern.UNICODE_CHARACTER_CLASS);

    private final BookService bookService;
    private final UserService userService;
    private final UserRepository userRepository;
    private final BookEntryRepository bookEntryRepository;
    private final ObjectMapper objectMapper;
    private final Validator validator;
    private final TransactionTemplate transaction;
    private final BookImportLimiter importLimiter;

    /**
     * Saves the books that are valid and that the user does not have yet.
     *
     * <p>A book is a duplicate if it has the ISBN of another one, as ISBN-10 or ISBN-13. If either
     * has no ISBN, the title and first author decide. Google Books is never called.
     *
     * <p>A user can run one import at a time, and a limited number per hour, see
     * {@link BookImportLimiter}.
     *
     * @param userId authenticated principal identifier
     * @param books books in the shape of {@link BookImportItem}
     * @return one result per book, in the same order
     */
    public BookImportResponse importBooks(String userId, List<JsonNode> books) {
        // Outside everything that needs a database connection.
        return importLimiter.run(userId, () -> importAllowedBooks(userId, books));
    }

    private BookImportResponse importAllowedBooks(String userId, List<JsonNode> books) {
        userService.assertUserExists(userId);

        LocalDateTime now = LocalDateTime.now().truncatedTo(ChronoUnit.MICROS);
        BookImportResult[] results = new BookImportResult[books.size()];
        List<Candidate> candidates = new ArrayList<>();
        for (int index = 0; index < results.length; index++) {
            try {
                candidates.add(toCandidate(index, books.get(index), now));
            } catch (InvalidBookException ex) {
                results[index] = BookImportResult.invalid(index, ex.getMessage());
            }
        }

        save(userId, candidates, results);
        return new BookImportResponse(Arrays.asList(results));
    }

    /**
     * Saves the candidates in one transaction. If the database refuses one of them, all are rolled
     * back and each half is tried again by itself, until only the refused book is left out. Each try
     * loads the library again, so values the database cannot store must be rejected before this:
     * that leaves only books that another request adds at the same time.
     */
    private void save(String userId, List<Candidate> candidates, BookImportResult[] results) {
        if (candidates.isEmpty()) {
            return;
        }
        try {
            List<BookImportResult> saved = transaction.execute(status -> saveTogether(userId, candidates));
            saved.forEach(result -> results[result.getIndex()] = result);
        } catch (DataIntegrityViolationException ex) {
            if (candidates.size() == 1) {
                int index = candidates.get(0).index();
                // Another request can add the same book after the check.
                results[index] = UniqueViolations.isUniqueViolation(ex)
                        ? BookImportResult.duplicate(index)
                        : BookImportResult.invalid(index, "The book contains a value that cannot be saved");
                return;
            }
            int middle = candidates.size() / 2;
            save(userId, candidates.subList(0, middle), results);
            save(userId, candidates.subList(middle, candidates.size()), results);
        }
    }

    private List<BookImportResult> saveTogether(String userId, List<Candidate> candidates) {
        // Makes imports by the same user wait for each other even on different app instances, which
        // the limiter does not cover, because no index catches duplicates by title. This must stay a lock that lets others insert books (Postgres: FOR NO KEY
        // UPDATE), or an import and a normal add of the same book could deadlock.
        userRepository.findByIdForUpdate(userId).orElseThrow(() -> new UserNotFoundException(userId));

        KnownBooks known = new KnownBooks();
        for (BookIdentity book : bookEntryRepository.findIdentitiesByUserId(userId)) {
            known.add(book.getIsbn(), titleKey(book.getTitle(), book.getFirstAuthor()));
        }

        List<Candidate> created = new ArrayList<>();
        List<BookEntry> entries = new ArrayList<>();
        List<BookImportResult> results = new ArrayList<>();
        for (Candidate candidate : candidates) {
            BookCreateRequest book = candidate.book();
            List<String> authors = book.getAuthors();
            TitleKey titleKey = titleKey(book.getTitle(),
                    authors == null || authors.isEmpty() ? null : authors.get(0));
            if (known.contains(book.getIsbn(), titleKey)) {
                results.add(BookImportResult.duplicate(candidate.index()));
                continue;
            }
            known.add(book.getIsbn(), titleKey);
            created.add(candidate);
            entries.add(bookService.newEntry(userId, book, book.getIsbn(), book.getPageCount(), candidate.createdAt()));
        }

        List<BookEntry> saved = bookEntryRepository.saveAllAndFlush(entries);
        for (int i = 0; i < saved.size(); i++) {
            results.add(BookImportResult.created(created.get(i).index(), bookService.toResponse(saved.get(i))));
        }
        return results;
    }

    private Candidate toCandidate(int index, JsonNode json, LocalDateTime now) throws InvalidBookException {
        BookImportItem item = parse(json);
        BookCreateRequest book = item.toCreateRequest();

        // The item itself only has a limit on the field that the request lacks.
        Set<ConstraintViolation<?>> violations = new HashSet<>(validator.validate(item));
        violations.addAll(validator.validate(book));
        if (!violations.isEmpty()) {
            throw new InvalidBookException(violations.stream()
                    .map(ConstraintViolation::getMessage)
                    .distinct()
                    .sorted()
                    .collect(Collectors.joining(". ")));
        }
        try {
            bookService.validateNewBook(book);
        } catch (ResponseStatusException ex) {
            throw new InvalidBookException(ex.getReason());
        }

        book.setIsbn(Isbns.parse(book.getIsbn()).orElse(null));
        if (book.getAuthors() != null) {
            book.setAuthors(book.getAuthors().stream().filter(author -> author != null && !author.isBlank()).toList());
        }
        return new Candidate(index, book, createdAt(item.getAddedAt(), index, now));
    }

    private BookImportItem parse(JsonNode json) throws InvalidBookException {
        if (json == null || !json.isObject()) {
            throw new InvalidBookException("Not a book");
        }
        try {
            return objectMapper.treeToValue(json, BookImportItem.class);
        } catch (JsonMappingException ex) {
            throw new InvalidBookException(ex.getPath().isEmpty()
                    ? "Not a book"
                    : "Invalid value for " + ex.getPath().get(0).getFieldName());
        } catch (JsonProcessingException ex) {
            throw new InvalidBookException("Not a book");
        }
    }

    /**
     * Places books from the same day a microsecond apart, so that they keep the order of the request.
     */
    private LocalDateTime createdAt(LocalDate addedAt, int index, LocalDateTime now) {
        LocalDateTime base = addedAt == null || addedAt.isAfter(now.toLocalDate()) ? now : addedAt.atStartOfDay();
        return base.plus(index, ChronoUnit.MICROS);
    }

    private static TitleKey titleKey(String title, String firstAuthor) {
        return new TitleKey(normalize(title), normalize(firstAuthor));
    }

    private static String normalize(String value) {
        return value == null ? "" : WHITESPACE.matcher(value).replaceAll(" ").strip().toLowerCase(Locale.ROOT);
    }

    /**
     * A valid book, with a normalized ISBN or none, and no blank authors.
     */
    private record Candidate(int index, BookCreateRequest book, LocalDateTime createdAt) {
    }

    private record TitleKey(String title, String firstAuthor) {
    }

    /**
     * Books the user has, and those added so far.
     */
    private static class KnownBooks {

        private final Set<String> isbns = new HashSet<>();
        private final Set<TitleKey> titles = new HashSet<>();
        private final Set<TitleKey> titlesWithoutIsbn = new HashSet<>();

        boolean contains(String isbn, TitleKey title) {
            if (isbn == null) {
                return titles.contains(title);
            }
            // Different editions have different ISBNs, so their titles are not compared.
            return isbns.contains(Isbns.toIsbn13(isbn)) || titlesWithoutIsbn.contains(title);
        }

        void add(String isbn, TitleKey title) {
            titles.add(title);
            if (isbn == null) {
                titlesWithoutIsbn.add(title);
            } else {
                isbns.add(Isbns.toIsbn13(isbn));
            }
        }
    }

    private static class InvalidBookException extends Exception {

        InvalidBookException(String message) {
            super(message);
        }
    }
}
