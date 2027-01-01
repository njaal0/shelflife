package com.shelflife.repository;

import com.shelflife.model.BookEntry;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;

public interface BookEntryRepository extends JpaRepository<BookEntry, String> {
    List<BookEntry> findByUserId(String userId);

    /**
     * Loads one page of a user's books, oldest first and those without a creation time last. The
     * order is total, so that no book is missed or repeated between pages.
     *
     * @param userId owner user id
     * @param pageable page to load, without a sort of its own
     * @return page of books
     */
    @Query("select b from BookEntry b where b.userId = :userId order by b.createdAt asc nulls last, b.id asc")
    Page<BookEntry> findByUserId(String userId, Pageable pageable);

    List<BookEntry> findByUserIdAndShelf(String userId, String shelf);

    /**
     * Like {@link #findByUserId(String, Pageable)}, for one shelf.
     *
     * @param userId owner user id
     * @param shelf shelf name
     * @param pageable page to load, without a sort of its own
     * @return page of books
     */
    @Query("select b from BookEntry b where b.userId = :userId and b.shelf = :shelf "
            + "order by b.createdAt asc nulls last, b.id asc")
    Page<BookEntry> findByUserIdAndShelf(String userId, String shelf, Pageable pageable);

    /**
     * Finds a single book for a user by ISBN.
     *
     * @param userId owner user id
     * @param isbn normalized ISBN value
     * @return matching book entry when present
     */
    Optional<BookEntry> findByUserIdAndIsbn(String userId, String isbn);

    /**
     * Loads what tells a user's books apart, without loading the books themselves.
     *
     * @param userId owner user id
     * @return one element per book
     */
    @Query("select b.isbn as isbn, b.title as title, a as firstAuthor "
            + "from BookEntry b left join b.authors a on index(a) = 0 where b.userId = :userId")
    List<BookIdentity> findIdentitiesByUserId(String userId);

    /**
     * Checks whether a user already has a book with the given ISBN.
     *
     * @param userId owner user id
     * @param isbn normalized ISBN value
     * @return true when a matching book entry exists
     */
    boolean existsByUserIdAndIsbn(String userId, String isbn);

    /**
     * Checks whether a user already has a book with the given Google Books volume id.
     *
     * @param userId owner user id
     * @param googleBookId Google Books volume identifier
     * @return true when a matching book entry exists
     */
    boolean existsByUserIdAndGoogleBookId(String userId, String googleBookId);

    Optional<BookEntry> findByIdAndUserId(String id, String userId);

    /**
     * Loads a user's book and locks the row until the transaction ends, for changes that only make
     * sense together, such as both ends of a date range.
     *
     * @param id book-entry identifier
     * @param userId owner user id
     * @return the book when present
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select b from BookEntry b where b.id = :id and b.userId = :userId")
    Optional<BookEntry> findByIdAndUserIdForUpdate(String id, String userId);

    /**
     * Finds every rated entry across all users for a given Google Books volume,
     * used to compute the community rating summary.
     *
     * @param googleBookId Google Books volume identifier
     * @return rated entries from any user who has saved this book
     */
    List<BookEntry> findByGoogleBookIdAndRatingIsNotNull(String googleBookId);

    /**
     * Sets only the page count of a user's book, and only if it has not changed since it was read,
     * leaving concurrent edits intact.
     *
     * @param id book-entry identifier
     * @param userId owner user id
     * @param expectedPageCount page count the book must still have; null for none
     * @param pageCount page count to store
     * @return number of updated rows; 0 when the book no longer exists or its page count changed
     */
    @Transactional
    @Modifying
    @Query("update BookEntry b set b.pageCount = :pageCount where b.id = :id and b.userId = :userId "
            + "and b.pageCount is not distinct from :expectedPageCount")
    int updatePageCount(String id, String userId, Integer expectedPageCount, Integer pageCount);

    long deleteByUserId(String userId);

    long countByUserId(String userId);

    /**
     * The parts of a book that show whether two entries are the same book.
     */
    interface BookIdentity {

        /**
         * Returns the normalized ISBN.
         *
         * @return ISBN-10 or ISBN-13; null when unknown
         */
        String getIsbn();

        /**
         * Returns the title as stored.
         *
         * @return title
         */
        String getTitle();

        /**
         * Returns the first author as stored.
         *
         * @return author name; null when there is none
         */
        String getFirstAuthor();
    }
}
