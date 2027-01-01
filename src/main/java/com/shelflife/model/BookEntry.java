package com.shelflife.model;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.BatchSize;
import org.hibernate.annotations.DynamicUpdate;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Entity
// Write only changed columns, so overlapping updates to different fields do not undo each other.
@DynamicUpdate
@Table(name = "book_entries")
public class BookEntry {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private String id;
    private String userId;
    private String googleBookId;
    private String isbn;
    private String title;
    // Loads the authors of a whole page of books in one query, instead of one query per book.
    @BatchSize(size = 100)
    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "book_entry_authors", joinColumns = @JoinColumn(name = "book_entry_id"))
    @OrderColumn(name = "idx")
    @Column(name = "author")
    private List<String> authors;
    private String coverImageUrl;
    private String shelf;
    private Integer rating;
    private String notes;
    /** When the user plans to read the book, as shown on the calendar. */
    private LocalDate plannedStart;
    private LocalDate plannedFinish;
    /** When the user actually read the book. Never filled in by the server. */
    private LocalDate startedAt;
    private LocalDate finishedAt;
    private Integer pageCount;
    private Integer currentPage;
    private LocalDateTime createdAt;
}
