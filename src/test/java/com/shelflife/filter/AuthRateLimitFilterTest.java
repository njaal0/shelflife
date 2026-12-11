package com.shelflife.filter;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

class AuthRateLimitFilterTest {

    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
    private final FilterChain filterChain = mock(FilterChain.class);

    @Test
    void doFilterInternal_allowsRequestsUnderTheLimit() throws Exception {
        AuthRateLimitFilter filter = new AuthRateLimitFilter(objectMapper, 3, 60);

        for (int i = 0; i < 3; i++) {
            MockHttpServletRequest request = loginRequest("203.0.113.1");
            MockHttpServletResponse response = new MockHttpServletResponse();
            filter.doFilterInternal(request, response, filterChain);
        }

        verify(filterChain, times(3)).doFilter(any(), any());
    }

    @Test
    void doFilterInternal_rejectsOnceLimitIsExceeded() throws Exception {
        AuthRateLimitFilter filter = new AuthRateLimitFilter(objectMapper, 2, 60);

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
        AuthRateLimitFilter filter = new AuthRateLimitFilter(objectMapper, 1, 60);

        filter.doFilterInternal(loginRequest("203.0.113.3"), new MockHttpServletResponse(), filterChain);

        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilterInternal(loginRequest("203.0.113.4"), response, filterChain);

        assertEquals(200, response.getStatus());
    }

    @Test
    void doFilterInternal_ignoresNonAuthPaths() throws Exception {
        AuthRateLimitFilter filter = new AuthRateLimitFilter(objectMapper, 1, 60);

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
}
