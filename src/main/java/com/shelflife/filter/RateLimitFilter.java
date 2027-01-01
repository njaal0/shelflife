package com.shelflife.filter;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shelflife.dto.ErrorResponse;
import com.shelflife.exception.ErrorCodes;
import com.shelflife.security.ClientIpResolver;
import com.shelflife.security.SlidingWindowRateLimiter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.server.PathContainer;
import org.springframework.http.server.RequestPath;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;

import java.io.IOException;
import java.time.LocalDateTime;
import java.util.List;

/**
 * Limits how often a single client can call the login, register and password endpoints, as basic
 * brute-force protection, and the public book search, to protect the Google Books quota. Endpoints
 * are grouped by the limit they use, and each endpoint counts separately per client, as told apart
 * by {@link ClientIpResolver}. See {@link SlidingWindowRateLimiter} for where the counts live.
 */
@Component
public class RateLimitFilter extends OncePerRequestFilter {

    private final ObjectMapper objectMapper;
    private final ClientIpResolver clientIpResolver;
    private final List<EndpointGroup> groups;

    /**
     * Creates the filter with one limit per endpoint group.
     *
     * @param objectMapper writes the error payload
     * @param clientIpResolver determines whom to count a request for
     * @param authMaxAttempts login or register calls allowed per window
     * @param authWindowSeconds window length for login and register
     * @param passwordMaxAttempts calls to one password endpoint allowed per window
     * @param passwordWindowSeconds window length for the password endpoints
     * @param searchMaxAttempts book searches allowed per window
     * @param searchWindowSeconds window length for book searches
     */
    public RateLimitFilter(ObjectMapper objectMapper,
                           ClientIpResolver clientIpResolver,
                           @Value("${app.rate-limit.auth.max-attempts:10}") int authMaxAttempts,
                           @Value("${app.rate-limit.auth.window-seconds:60}") long authWindowSeconds,
                           @Value("${app.rate-limit.password.max-attempts:10}") int passwordMaxAttempts,
                           @Value("${app.rate-limit.password.window-seconds:300}") long passwordWindowSeconds,
                           @Value("${app.rate-limit.search.max-attempts:60}") int searchMaxAttempts,
                           @Value("${app.rate-limit.search.window-seconds:60}") long searchWindowSeconds) {
        this.objectMapper = objectMapper;
        this.clientIpResolver = clientIpResolver;
        this.groups = List.of(
                new EndpointGroup(new SlidingWindowRateLimiter(authMaxAttempts, authWindowSeconds), List.of(
                        endpoint(HttpMethod.POST, "/api/auth/login"),
                        endpoint(HttpMethod.POST, "/api/auth/register"))),
                new EndpointGroup(new SlidingWindowRateLimiter(passwordMaxAttempts, passwordWindowSeconds), List.of(
                        endpoint(HttpMethod.POST, "/api/auth/password-reset/request"),
                        endpoint(HttpMethod.POST, "/api/auth/password-reset/confirm"),
                        endpoint(HttpMethod.PUT, "/api/users/me/password"))),
                new EndpointGroup(new SlidingWindowRateLimiter(searchMaxAttempts, searchWindowSeconds), List.of(
                        endpoint(HttpMethod.GET, "/api/books/search")))
        );
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        if (!isAllowed(request)) {
            rejectTooManyRequests(response);
            return;
        }

        filterChain.doFilter(request, response);
    }

    private boolean isAllowed(HttpServletRequest request) {
        // Parsed and matched like Spring MVC does, which decodes the path: comparing the raw URI
        // would let /api/auth/%6cogin reach the login endpoint unlimited.
        PathContainer path = RequestPath.parse(request.getRequestURI(), request.getContextPath())
                .pathWithinApplication();
        // Spring MVC also runs GET endpoints for HEAD requests.
        String method = HttpMethod.HEAD.matches(request.getMethod()) ? HttpMethod.GET.name() : request.getMethod();
        for (EndpointGroup group : groups) {
            for (Endpoint endpoint : group.endpoints()) {
                if (endpoint.matches(method, path)) {
                    return group.limiter().tryAcquire(endpoint + "|" + clientIpResolver.resolve(request));
                }
            }
        }
        return true;
    }

    private static Endpoint endpoint(HttpMethod method, String pattern) {
        return new Endpoint(method, PathPatternParser.defaultInstance.parse(pattern));
    }

    private void rejectTooManyRequests(HttpServletResponse response) throws IOException {
        response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");

        ErrorResponse payload = ErrorResponse.builder()
                .code(ErrorCodes.RATE_LIMITED)
                .message("Too many requests. Please try again later.")
                .timestamp(LocalDateTime.now())
                .build();

        response.getWriter().write(objectMapper.writeValueAsString(payload));
    }

    /**
     * Endpoints that share a limit, though not a count.
     */
    private record EndpointGroup(SlidingWindowRateLimiter limiter, List<Endpoint> endpoints) {
    }

    private record Endpoint(HttpMethod method, PathPattern pattern) {

        boolean matches(String requestMethod, PathContainer path) {
            return method.matches(requestMethod) && pattern.matches(path);
        }

        @Override
        public String toString() {
            return method + " " + pattern.getPatternString();
        }
    }
}
