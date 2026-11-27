package com.shelflife.filter;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.shelflife.security.JwtService;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

class JwtAuthFilterTest {

    private static final String SECRET = "a-sufficiently-long-jwt-signing-secret-32+";

    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
    private final JwtService jwtService = new JwtService(SECRET, 60);
    private final JwtAuthFilter filter = new JwtAuthFilter(jwtService, objectMapper);
    private final FilterChain filterChain = mock(FilterChain.class);

    @BeforeEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void doFilterInternal_shouldAuthenticateWithValidToken() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRequestURI("/api/shelves");
        request.addHeader("Authorization", "Bearer " + jwtService.generateAccessToken("user-1"));
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilterInternal(request, response, filterChain);

        assertEquals("user-1", SecurityContextHolder.getContext().getAuthentication().getName());
        verify(filterChain).doFilter(request, response);
    }

    @Test
    void doFilterInternal_shouldReturnUnauthorizedOnInvalidToken() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRequestURI("/api/shelves");
        request.addHeader("Authorization", "Bearer not-a-real-jwt");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilterInternal(request, response, filterChain);

        assertEquals(401, response.getStatus());
        assertUnauthorizedPayload(response, "Invalid or expired token");
        assertNull(SecurityContextHolder.getContext().getAuthentication());
    }

    @Test
    void doFilterInternal_shouldReturnUnauthorizedOnExpiredToken() throws Exception {
        JwtService expiredTokenIssuer = new JwtService(SECRET, 0);
        String token = expiredTokenIssuer.generateAccessToken("user-1");
        Thread.sleep(5);

        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRequestURI("/api/shelves");
        request.addHeader("Authorization", "Bearer " + token);
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilterInternal(request, response, filterChain);

        assertEquals(401, response.getStatus());
        assertUnauthorizedPayload(response, "Invalid or expired token");
    }

    @Test
    void doFilterInternal_shouldReturnUnauthorizedWhenAuthorizationHeaderMissing() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRequestURI("/api/shelves");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilterInternal(request, response, filterChain);

        assertEquals(401, response.getStatus());
        assertUnauthorizedPayload(response, "Missing Authorization header");
        verifyNoInteractions(filterChain);
    }

    @Test
    void doFilterInternal_shouldReturnUnauthorizedWhenAuthorizationHeaderMalformed() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRequestURI("/api/shelves");
        request.addHeader("Authorization", "Token not-a-bearer");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilterInternal(request, response, filterChain);

        assertEquals(401, response.getStatus());
        assertUnauthorizedPayload(response, "Invalid Authorization header");
        verifyNoInteractions(filterChain);
    }

    @Test
    void doFilterInternal_shouldReturnUnauthorizedWhenBearerTokenMissing() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRequestURI("/api/shelves");
        request.addHeader("Authorization", "Bearer   ");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilterInternal(request, response, filterChain);

        assertEquals(401, response.getStatus());
        assertUnauthorizedPayload(response, "Missing bearer token");
        verifyNoInteractions(filterChain);
    }

    @Test
    void doFilterInternal_shouldAllowAnonymousSearchEndpoint() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRequestURI("/api/books/search");
        request.setMethod("GET");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilterInternal(request, response, filterChain);

        verify(filterChain).doFilter(request, response);
    }

    @Test
    void doFilterInternal_shouldAllowAnonymousAuthEndpoints() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRequestURI("/api/auth/login");
        request.setMethod("POST");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilterInternal(request, response, filterChain);

        verify(filterChain).doFilter(request, response);
    }

    private void assertUnauthorizedPayload(MockHttpServletResponse response, String expectedMessage) throws Exception {
        String contentType = response.getContentType();
        assertTrue(contentType != null && contentType.startsWith("application/json"));

        JsonNode node = objectMapper.readTree(response.getContentAsString());
        assertEquals("UNAUTHORIZED", node.path("code").asText());
        assertEquals(expectedMessage, node.path("message").asText());
        assertEquals(false, node.path("timestamp").isMissingNode());
    }
}
