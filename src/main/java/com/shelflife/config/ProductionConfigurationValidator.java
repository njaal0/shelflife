package com.shelflife.config;

import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.stream.Collectors;

/**
 * Validates production-sensitive configuration at startup.
 *
 * <p>Outside the local profile, this validator enforces that a sufficiently strong JWT
 * signing secret is configured and that CORS origins are explicitly configured with
 * non-localhost values.
 */
@Slf4j
@Component
public class ProductionConfigurationValidator {

    private static final int MIN_JWT_SECRET_LENGTH = 32;

    private final Environment environment;
    private final String jwtSecret;
    private final List<String> allowedOrigins;

    /**
     * Creates a validator for runtime configuration safeguards.
     *
     * @param environment active Spring environment
     * @param jwtSecret configured JWT signing secret
     * @param allowedOrigins configured CORS allowed origins
     */
    public ProductionConfigurationValidator(
            Environment environment,
            @Value("${jwt.secret:}") String jwtSecret,
            @Value("${app.cors.allowed-origins:}") List<String> allowedOrigins) {
        this.environment = environment;
        this.jwtSecret = jwtSecret;
        this.allowedOrigins = allowedOrigins;
    }

    /**
     * Performs fail-fast validation for non-local deployments.
     */
    @PostConstruct
    public void validate() {
        if (isStrictLocalProfile()) {
            log.debug("Skipping production configuration validation under local profile");
            return;
        }

        if (jwtSecret == null || jwtSecret.isBlank()) {
            throw new IllegalStateException("jwt.secret must be configured outside local profile");
        }

        if (jwtSecret.length() < MIN_JWT_SECRET_LENGTH) {
            throw new IllegalStateException(
                    "jwt.secret must be at least " + MIN_JWT_SECRET_LENGTH + " characters outside local profile"
            );
        }

        List<String> normalizedOrigins = normalizeOrigins(allowedOrigins);
        if (normalizedOrigins.isEmpty()) {
            throw new IllegalStateException("app.cors.allowed-origins must contain at least one origin");
        }

        if (normalizedOrigins.stream().anyMatch("*"::equals)) {
            throw new IllegalStateException("app.cors.allowed-origins must not contain wildcard '*'");
        }

        if (normalizedOrigins.stream().anyMatch(this::isLocalhostOrigin)) {
            throw new IllegalStateException(
                    "app.cors.allowed-origins must not contain localhost origins outside local profile"
            );
        }
    }

    private boolean isStrictLocalProfile() {
        String[] activeProfiles = environment.getActiveProfiles();
        boolean containsLocal = Arrays.stream(activeProfiles)
                .anyMatch("local"::equalsIgnoreCase);

        if (containsLocal && activeProfiles.length > 1) {
            throw new IllegalStateException(
                    "The local profile must not be combined with non-local profiles"
            );
        }

        return containsLocal;
    }

    private List<String> normalizeOrigins(List<String> origins) {
        if (origins == null) {
            return List.of();
        }

        return origins.stream()
                .map(origin -> origin == null ? "" : origin.trim())
                .filter(origin -> !origin.isEmpty())
                .collect(Collectors.toList());
    }

    private boolean isLocalhostOrigin(String origin) {
        String lower = origin.toLowerCase(Locale.ROOT);
        return lower.contains("://localhost")
                || lower.contains("://127.0.0.1")
                || lower.contains("://[::1]");
    }
}
