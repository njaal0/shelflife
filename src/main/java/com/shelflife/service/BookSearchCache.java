package com.shelflife.service;

import com.shelflife.dto.BookSearchResult;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

/**
 * Remembers search results in memory, so that repeated searches do not use up the Google Books
 * quota. Each app instance has its own cache.
 *
 * <p>When the cache is full, the results that have gone unused the longest are dropped. Identical
 * searches at the same time share one call, including its failure, but failures are not remembered.
 */
@Component
public class BookSearchCache {

    private final long ttlNanos;
    private final LongSupplier nanoClock;
    /** Both maps are guarded by the lock of this one, which is never held during a call. */
    private final Map<String, StoredSearch> entries;
    private final Map<String, CompletableFuture<List<BookSearchResult>>> running = new HashMap<>();

    /**
     * Creates an empty cache. A lifetime or size of 0 turns remembering off.
     *
     * @param ttlMinutes how long results are remembered, in minutes
     * @param maxEntries number of searches to remember
     */
    @Autowired
    public BookSearchCache(@Value("${app.search-cache.ttl-minutes:1440}") long ttlMinutes,
                           @Value("${app.search-cache.max-entries:1000}") int maxEntries) {
        this(Duration.ofMinutes(ttlMinutes), maxEntries, System::nanoTime);
    }

    BookSearchCache(Duration ttl, int maxEntries, LongSupplier nanoClock) {
        this.ttlNanos = ttl.toNanos();
        this.nanoClock = nanoClock;
        this.entries = new LinkedHashMap<>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, StoredSearch> eldest) {
                return size() > maxEntries;
            }
        };
    }

    /**
     * Returns the remembered results of a search, or runs it.
     *
     * @param query normalized query
     * @param search runs the search; what it throws reaches everyone waiting for it
     * @return results the caller may change freely
     */
    public List<BookSearchResult> get(String query, Supplier<List<BookSearchResult>> search) {
        CompletableFuture<List<BookSearchResult>> own = new CompletableFuture<>();
        CompletableFuture<List<BookSearchResult>> other;
        synchronized (entries) {
            StoredSearch entry = entries.get(query);
            if (entry != null && nanoClock.getAsLong() - entry.storedAt() < ttlNanos) {
                return copy(entry.results());
            }
            entries.remove(query);
            other = running.putIfAbsent(query, own);
        }
        return copy(other == null ? run(query, search, own) : await(other));
    }

    private List<BookSearchResult> run(String query,
                                       Supplier<List<BookSearchResult>> search,
                                       CompletableFuture<List<BookSearchResult>> future) {
        try {
            List<BookSearchResult> results = search.get();
            synchronized (entries) {
                entries.put(query, new StoredSearch(results, nanoClock.getAsLong()));
                running.remove(query);
            }
            future.complete(results);
            return results;
        } catch (RuntimeException | Error ex) {
            synchronized (entries) {
                running.remove(query);
            }
            future.completeExceptionally(ex);
            throw ex;
        }
    }

    private List<BookSearchResult> await(CompletableFuture<List<BookSearchResult>> future) {
        try {
            return future.join();
        } catch (CompletionException ex) {
            if (ex.getCause() instanceof RuntimeException cause) {
                throw cause;
            }
            throw ex;
        }
    }

    private List<BookSearchResult> copy(List<BookSearchResult> results) {
        List<BookSearchResult> copies = new ArrayList<>(results.size());
        for (BookSearchResult result : results) {
            List<String> authors = result.getAuthors();
            copies.add(result.toBuilder().authors(authors == null ? null : new ArrayList<>(authors)).build());
        }
        return copies;
    }

    private record StoredSearch(List<BookSearchResult> results, long storedAt) {
    }
}
