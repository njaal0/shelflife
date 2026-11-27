package com.shelflife.filter;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shelflife.dto.ErrorResponse;
import com.shelflife.security.JwtService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.LocalDateTime;
import java.util.List;

/**
 * Authenticates {@code /api/**} requests against a self-issued JWT access token.
 *
 * <p>Verification is purely cryptographic and stateless — it does not touch the database.
 * A token for a since-deleted user still verifies until it expires; downstream services
 * guard against that via {@code UserService.assertUserExists}.
 */
@Slf4j
@Component
public class JwtAuthFilter extends OncePerRequestFilter {

    private static final String AUTHORIZATION_HEADER = "Authorization";
    private static final String BEARER_PREFIX = "Bearer ";
    private static final String PUBLIC_SEARCH_PATH = "/api/books/search";
    private static final String BOOKS_PATH_PREFIX = "/api/books/";
    private static final String RATINGS_PATH_SUFFIX = "/ratings";
    private static final String AUTH_PATH_PREFIX = "/api/auth/";

    private final JwtService jwtService;
    private final ObjectMapper objectMapper;

    public JwtAuthFilter(JwtService jwtService, ObjectMapper objectMapper) {
        this.jwtService = jwtService;
        this.objectMapper = objectMapper;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        if (!requiresAuthentication(request)) {
            filterChain.doFilter(request, response);
            return;
        }

        String authHeader = request.getHeader(AUTHORIZATION_HEADER);
        if (authHeader == null || authHeader.isBlank()) {
            rejectUnauthorized(response, "Missing Authorization header");
            return;
        }

        if (!authHeader.startsWith(BEARER_PREFIX)) {
            rejectUnauthorized(response, "Invalid Authorization header");
            return;
        }

        String token = authHeader.substring(BEARER_PREFIX.length()).trim();
        if (token.isEmpty()) {
            rejectUnauthorized(response, "Missing bearer token");
            return;
        }

        try {
            String userId = jwtService.parseSubject(token);
            UsernamePasswordAuthenticationToken authentication =
                    new UsernamePasswordAuthenticationToken(
                            userId,
                            null,
                            List.of(new SimpleGrantedAuthority("ROLE_USER"))
                    );
            SecurityContextHolder.getContext().setAuthentication(authentication);
        } catch (Exception e) {
            log.warn("Authentication rejected: {}", e.getMessage());
            rejectUnauthorized(response, "Invalid or expired token");
            return;
        }

        filterChain.doFilter(request, response);
    }

    private boolean requiresAuthentication(HttpServletRequest request) {
        String path = request.getRequestURI();
        if (path == null || !path.startsWith("/api/")) {
            return false;
        }

        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
            return false;
        }

        if (path.startsWith(AUTH_PATH_PREFIX)) {
            return false;
        }

        if ("GET".equalsIgnoreCase(request.getMethod())) {
            if (PUBLIC_SEARCH_PATH.equals(path)) {
                return false;
            }
            if (path.startsWith(BOOKS_PATH_PREFIX) && path.endsWith(RATINGS_PATH_SUFFIX)) {
                return false;
            }
        }

        return true;
    }

    private void rejectUnauthorized(HttpServletResponse response, String message) throws IOException {
        SecurityContextHolder.clearContext();
        response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");

        ErrorResponse payload = ErrorResponse.builder()
                .code("UNAUTHORIZED")
                .message(message)
                .timestamp(LocalDateTime.now())
                .build();

        response.getWriter().write(objectMapper.writeValueAsString(payload));
    }
}
