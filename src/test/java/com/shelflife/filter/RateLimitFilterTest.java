package com.shelflife.filter;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shelflife.security.ClientIpResolver;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

class RateLimitFilterTest {

    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
    private final FilterChain filterChain = mock(FilterChain.class);

    @Test
    void doFilterInternal_allowsRequestsUnderTheLimit() throws Exception {
        RateLimitFilter filter = filter(3, 60);

        for (int i = 0; i < 3; i++) {
            MockHttpServletRequest request = loginRequest("203.0.113.1");
            MockHttpServletResponse response = new MockHttpServletResponse();
            filter.doFilterInternal(request, response, filterChain);
        }

        verify(filterChain, times(3)).doFilter(any(), any());
    }

    @Test
    void doFilterInternal_rejectsOnceLimitIsExceeded() throws Exception {
        RateLimitFilter filter = filter(2, 60);

        for (int i = 0; i < 2; i++) {
            filter.doFilterInternal(loginRequest("203.0.113.2"), new MockHttpServletResponse(), filterChain);
        }

        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilterInternal(loginRequest("203.0.113.2"), response, filterChain);

        assertEquals(429, response.getStatus());
        assertTrue(response.getContentAsString().contains("RATE_LIMITED"));
    }

    @Test
    void doFilterInternal_tracksDifferentIpsIndependently() throws Exception {
        RateLimitFilter filter = filter(1, 60);

        filter.doFilterInternal(loginRequest("203.0.113.3"), new MockHttpServletResponse(), filterChain);

        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilterInternal(loginRequest("203.0.113.4"), response, filterChain);

        assertEquals(200, response.getStatus());
    }

    @Test
    void doFilterInternal_tracksAnIpv6NetworkAsOneClient() throws Exception {
        RateLimitFilter filter = filter(1, 60);
        filter.doFilterInternal(loginRequest("2001:db8:1:2::1"), new MockHttpServletResponse(), filterChain);

        MockHttpServletResponse sameNetwork = new MockHttpServletResponse();
        filter.doFilterInternal(loginRequest("2001:db8:1:2:a:b:c:d"), sameNetwork, filterChain);
        MockHttpServletResponse otherNetwork = new MockHttpServletResponse();
        filter.doFilterInternal(loginRequest("2001:db8:1:3::1"), otherNetwork, filterChain);

        assertEquals(429, sameNetwork.getStatus());
        assertEquals(200, otherNetwork.getStatus());
    }

    @Test
    void doFilterInternal_ignoresNonAuthPaths() throws Exception {
        RateLimitFilter filter = filter(1, 60);

        MockHttpServletRequest first = new MockHttpServletRequest("GET", "/api/shelves");
        filter.doFilterInternal(first, new MockHttpServletResponse(), filterChain);

        MockHttpServletRequest second = new MockHttpServletRequest("GET", "/api/shelves");
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilterInternal(second, response, filterChain);

        assertEquals(200, response.getStatus());
    }

    private MockHttpServletRequest loginRequest(String remoteAddr) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/auth/login");
        request.setRemoteAddr(remoteAddr);
        return request;
    }

    @Test
    void doFilterInternal_cannotBeBypassedWithFakeForwardedAddresses() throws Exception {
        RateLimitFilter filter = filter(1, 60);

        MockHttpServletRequest first = loginRequest("203.0.113.5");
        first.addHeader("X-Forwarded-For", "198.51.100.1");
        filter.doFilterInternal(first, new MockHttpServletResponse(), filterChain);

        MockHttpServletRequest second = loginRequest("203.0.113.5");
        second.addHeader("X-Forwarded-For", "198.51.100.2");
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilterInternal(second, response, filterChain);

        assertEquals(429, response.getStatus());
    }

    @Test
    void doFilterInternal_limitsThePasswordEndpointsSeparately() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(objectMapper, new ClientIpResolver(0), 5, 60, 1, 60, 5, 60);
        String[][] endpoints = {
                {"POST", "/api/auth/password-reset/request"},
                {"POST", "/api/auth/password-reset/confirm"},
                {"PUT", "/api/users/me/password"}
        };

        for (String[] endpoint : endpoints) {
            assertEquals(200, statusOf(filter, endpoint[0], endpoint[1]));
            assertEquals(429, statusOf(filter, endpoint[0], endpoint[1]));
        }
        assertEquals(200, statusOf(filter, "POST", "/api/auth/login"));
        assertEquals(200, statusOf(filter, "PUT", "/api/users/me"));
    }

    @Test
    void doFilterInternal_limitsSearchesPerClient() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(objectMapper, new ClientIpResolver(0), 5, 60, 5, 60, 2, 60);

        assertEquals(200, statusOf(filter, "GET", "/api/books/search"));
        // Runs the same search as GET.
        assertEquals(200, statusOf(filter, "HEAD", "/api/books/search"));
        assertEquals(429, statusOf(filter, "GET", "/api/books/search"));
        assertEquals(429, statusOf(filter, "HEAD", "/api/books/search"));

        assertEquals(200, statusOf(filter, "OPTIONS", "/api/books/search"));
        assertEquals(200, statusOf(filter, "GET", "/api/books/some-id/ratings"));
        assertEquals(200, statusOf(filter, "POST", "/api/auth/login"));
        MockHttpServletRequest otherClient = new MockHttpServletRequest("GET", "/api/books/search");
        otherClient.setRemoteAddr("203.0.113.9");
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilterInternal(otherClient, response, filterChain);
        assertEquals(200, response.getStatus());
    }

    private RateLimitFilter filter(int maxAttempts, long windowSeconds) {
        return new RateLimitFilter(objectMapper, new ClientIpResolver(0), maxAttempts, windowSeconds, 10, 300, 60, 60);
    }

    private int statusOf(RateLimitFilter filter, String method, String path) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilterInternal(new MockHttpServletRequest(method, path), response, filterChain);
        return response.getStatus();
    }

    @Test
    void doFilterInternal_allowsExactlyTheLimitUnderConcurrency() throws Exception {
        RateLimitFilter filter = filter(10, 60);
        AtomicInteger allowed = new AtomicInteger();
        ExecutorService executor = Executors.newFixedThreadPool(8);
        for (int i = 0; i < 200; i++) {
            executor.submit(() -> {
                filter.doFilterInternal(loginRequest("203.0.113.6"), new MockHttpServletResponse(),
                        (request, response) -> allowed.incrementAndGet());
                return null;
            });
        }
        executor.shutdown();

        assertTrue(executor.awaitTermination(30, TimeUnit.SECONDS));
        assertEquals(10, allowed.get());
    }
}
