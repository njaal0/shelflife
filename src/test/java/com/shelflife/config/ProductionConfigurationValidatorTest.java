package com.shelflife.config;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class ProductionConfigurationValidatorTest {

    private static final String VALID_SECRET = "a-sufficiently-long-jwt-signing-secret-32+";

    @Test
    void validate_shouldAllowLocalProfileWithRelaxedSettings() {
        ProductionConfigurationValidator validator = new ProductionConfigurationValidator(
                new MockEnvironment().withProperty("spring.profiles.active", "local"),
                "",
                List.of("http://localhost:3000")
        );

        assertDoesNotThrow(validator::validate);
    }

    @Test
    void validate_shouldRejectMissingJwtSecretOutsideLocalProfile() {
        ProductionConfigurationValidator validator = new ProductionConfigurationValidator(
                new MockEnvironment().withProperty("spring.profiles.active", "prod"),
                "",
                List.of("https://app.shelflife.com")
        );

        IllegalStateException ex = assertThrows(IllegalStateException.class, validator::validate);
        assertEquals("jwt.secret must be configured outside local profile", ex.getMessage());
    }

    @Test
    void validate_shouldRejectShortJwtSecretOutsideLocalProfile() {
        ProductionConfigurationValidator validator = new ProductionConfigurationValidator(
                new MockEnvironment().withProperty("spring.profiles.active", "prod"),
                "too-short",
                List.of("https://app.shelflife.com")
        );

        IllegalStateException ex = assertThrows(IllegalStateException.class, validator::validate);
        assertEquals("jwt.secret must be at least 32 characters outside local profile", ex.getMessage());
    }

    @Test
    void validate_shouldRejectWildcardCorsOriginOutsideLocalProfile() {
        ProductionConfigurationValidator validator = new ProductionConfigurationValidator(
                new MockEnvironment().withProperty("spring.profiles.active", "prod"),
                VALID_SECRET,
                List.of("*")
        );

        IllegalStateException ex = assertThrows(IllegalStateException.class, validator::validate);
        assertEquals("app.cors.allowed-origins must not contain wildcard '*'", ex.getMessage());
    }

    @Test
    void validate_shouldRejectLocalhostCorsOriginOutsideLocalProfile() {
        ProductionConfigurationValidator validator = new ProductionConfigurationValidator(
                new MockEnvironment().withProperty("spring.profiles.active", "prod"),
                VALID_SECRET,
                List.of("http://localhost:3000")
        );

        IllegalStateException ex = assertThrows(IllegalStateException.class, validator::validate);
        assertEquals(
                "app.cors.allowed-origins must not contain localhost origins outside local profile",
                ex.getMessage()
        );
    }

    @Test
    void validate_shouldAllowSecureProductionConfiguration() {
        ProductionConfigurationValidator validator = new ProductionConfigurationValidator(
                new MockEnvironment().withProperty("spring.profiles.active", "prod"),
                VALID_SECRET,
                List.of("https://app.shelflife.com", "https://admin.shelflife.com")
        );

        assertDoesNotThrow(validator::validate);
    }

    @Test
    void validate_shouldRejectMixedLocalAndNonLocalProfiles() {
        ProductionConfigurationValidator validator = new ProductionConfigurationValidator(
                new MockEnvironment().withProperty("spring.profiles.active", "local,prod"),
                VALID_SECRET,
                List.of("https://app.shelflife.com")
        );

        IllegalStateException ex = assertThrows(IllegalStateException.class, validator::validate);
        assertEquals("The local profile must not be combined with non-local profiles", ex.getMessage());
    }

    @Test
    void validate_shouldRejectMissingCorsOriginsWhenNoProfileIsActive() {
        ProductionConfigurationValidator validator = new ProductionConfigurationValidator(
                new MockEnvironment(),
                VALID_SECRET,
                List.of(" ")
        );

        IllegalStateException ex = assertThrows(IllegalStateException.class, validator::validate);
        assertEquals("app.cors.allowed-origins must contain at least one origin", ex.getMessage());
    }
}
