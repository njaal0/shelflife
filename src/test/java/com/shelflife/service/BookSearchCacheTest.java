package com.shelflife.service;

import com.shelflife.dto.BookSearchResult;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class BookSearchCacheTest {

    private static final int THREADS = 8;

    private final AtomicLong clock = new AtomicLong();
    private final AtomicInteger calls = new AtomicInteger();
    private final BookSearchCache cache = new BookSearchCache(Duration.ofMinutes(10), 2, clock::get);

    @Test
    void get_shouldRememberResultsUntilTheyExpire() {
        search("a");
        clock.set(Duration.ofMinutes(10).toNanos() - 1);
        search("a");
        assertEquals(1, calls.get());

        clock.set(Duration.ofMinutes(10).toNanos());
        search("a");
        assertEquals(2, calls.get());
    }

    @Test
    void get_shouldDropTheLeastRecentlyUsedResultsWhenFull() {
        search("a");
        search("b");
        search("a");
        search("c");
        assertEquals(3, calls.get());

        search("a");
        search("c");
        assertEquals(3, calls.get());
        search("b");
        assertEquals(4, calls.get());
    }

    @Test
    void get_shouldRememberNothingWithoutLifetimeOrSize() {
        for (BookSearchCache off : List.of(new BookSearchCache(0, 10), new BookSearchCache(10, 0))) {
            calls.set(0);
            off.get("a", this::results);
            off.get("a", this::results);
            assertEquals(2, calls.get());
        }
    }

    @Test
    void get_shouldNotRememberFailures() {
        IllegalStateException failure = new IllegalStateException("down");

        assertSame(failure, assertThrows(IllegalStateException.class, () -> cache.get("a", () -> {
            throw failure;
        })));

        assertEquals("a", search("a").get(0).getTitle());
        assertEquals(1, calls.get());
    }

    @Test
    void get_shouldNotLetCallersChangeWhatIsRemembered() {
        for (int i = 0; i < 2; i++) {
            List<BookSearchResult> results = search("a");
            assertEquals(1, results.size());
            assertEquals("a", results.get(0).getTitle());
            assertEquals(List.of("Author"), results.get(0).getAuthors());

            results.get(0).setTitle("changed");
            results.get(0).getAuthors().add("changed");
            results.clear();
        }
        assertEquals(1, search("a").size());
        assertEquals(1, calls.get());
    }

    @Test
    void get_shouldShareOneCallBetweenSimultaneousSearches() throws Exception {
        List<CompletableFuture<List<BookSearchResult>>> searches = searchSimultaneously(this::results);

        for (CompletableFuture<List<BookSearchResult>> search : searches) {
            assertEquals("a", search.orTimeout(30, TimeUnit.SECONDS).join().get(0).getTitle());
        }
        assertEquals(1, calls.get());
    }

    @Test
    void get_shouldShareAFailureBetweenSimultaneousSearchesOnly() throws Exception {
        List<CompletableFuture<List<BookSearchResult>>> searches = searchSimultaneously(() -> {
            calls.incrementAndGet();
            throw new IllegalStateException("down");
        });

        for (CompletableFuture<List<BookSearchResult>> search : searches) {
            CompletionException ex = assertThrows(CompletionException.class,
                    () -> search.orTimeout(30, TimeUnit.SECONDS).join());
            assertEquals(IllegalStateException.class, ex.getCause().getClass());
        }
        assertEquals(1, calls.get());
        search("a");
        assertEquals(2, calls.get());
    }

    @Test
    void get_shouldNotHoldUpOtherSearches() throws Exception {
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch finish = new CountDownLatch(1);
        CompletableFuture<?> slow = CompletableFuture.runAsync(() -> cache.get("slow", () -> {
            started.countDown();
            await(finish);
            return results();
        }), task -> new Thread(task).start());
        await(started);

        CompletableFuture.runAsync(() -> search("b"), task -> new Thread(task).start()).get(30, TimeUnit.SECONDS);

        finish.countDown();
        slow.get(30, TimeUnit.SECONDS);
    }

    /**
     * Starts identical searches, and lets the first one finish only once all others wait for it.
     */
    private List<CompletableFuture<List<BookSearchResult>>> searchSimultaneously(
            Supplier<List<BookSearchResult>> outcome) throws Exception {
        CountDownLatch finish = new CountDownLatch(1);
        List<Thread> threads = new ArrayList<>();
        List<CompletableFuture<List<BookSearchResult>>> searches = new ArrayList<>();
        for (int i = 0; i < THREADS; i++) {
            searches.add(CompletableFuture.supplyAsync(() -> cache.get("a", () -> {
                await(finish);
                return outcome.get();
            }), task -> {
                Thread thread = new Thread(task);
                threads.add(thread);
                thread.start();
            }));
        }
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(30);
        while (!threads.stream().allMatch(thread -> thread.getState() == Thread.State.WAITING
                || thread.getState() == Thread.State.TIMED_WAITING)) {
            assertTrue(System.nanoTime() < deadline, "the searches never waited");
            Thread.sleep(5);
        }
        finish.countDown();
        return searches;
    }

    private List<BookSearchResult> search(String title) {
        return cache.get(title, () -> {
            calls.incrementAndGet();
            return List.of(BookSearchResult.builder().title(title).authors(List.of("Author")).build());
        });
    }

    private List<BookSearchResult> results() {
        calls.incrementAndGet();
        return List.of(BookSearchResult.builder().title("a").build());
    }

    private static void await(CountDownLatch latch) {
        try {
            assertTrue(latch.await(30, TimeUnit.SECONDS));
        } catch (InterruptedException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
