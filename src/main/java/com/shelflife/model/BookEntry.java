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

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Entity
@Table(name = "book_entries")
public class BookEntry {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private String id;
    private String userId;
    private String googleBookId;
    private String isbn;
    private String title;
    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "book_entry_authors", joinColumns = @JoinColumn(name = "book_entry_id"))
    @OrderColumn(name = "idx")
    @Column(name = "author")
    private List<String> authors;
    private String coverImageUrl;
    private String shelf;
    private Integer rating;
    private String notes;
    private LocalDate startedAt;
    private LocalDate finishedAt;
    private LocalDateTime createdAt;
}
