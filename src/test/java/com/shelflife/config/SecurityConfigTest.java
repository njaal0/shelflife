package com.shelflife.config;

import com.shelflife.filter.AuthRateLimitFilter;
import com.shelflife.filter.JwtAuthFilter;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

class SecurityConfigTest {

    @Test
    void corsConfigurationSource_shouldNormalizeAllowedOrigins() {
        SecurityConfig config = new SecurityConfig(mock(JwtAuthFilter.class), mock(AuthRateLimitFilter.class));

        CorsConfigurationSource source =
                config.corsConfigurationSource(List.of(" https://app.shelflife.com ", "http://localhost:3000"));

        CorsConfiguration cors = source.getCorsConfiguration(new MockHttpServletRequest());
        assertNotNull(cors);
        assertEquals(List.of("https://app.shelflife.com", "http://localhost:3000"), cors.getAllowedOrigins());
    }

    @Test
    void corsConfigurationSource_shouldRejectWildcardOrigin() {
        SecurityConfig config = new SecurityConfig(mock(JwtAuthFilter.class), mock(AuthRateLimitFilter.class));

        IllegalStateException ex = assertThrows(IllegalStateException.class,
                () -> config.corsConfigurationSource(List.of("*")));

        assertEquals("Wildcard CORS origin '*' is not allowed when credentials are enabled", ex.getMessage());
    }

    @Test
    void corsConfigurationSource_shouldRejectBlankOriginList() {
        SecurityConfig config = new SecurityConfig(mock(JwtAuthFilter.class), mock(AuthRateLimitFilter.class));

        IllegalStateException ex = assertThrows(IllegalStateException.class,
                () -> config.corsConfigurationSource(List.of(" ", "")));

        assertEquals("app.cors.allowed-origins must contain at least one origin", ex.getMessage());
    }

    @Test
    void passwordEncoder_shouldHashAndVerifyPasswords() {
        SecurityConfig config = new SecurityConfig(mock(JwtAuthFilter.class), mock(AuthRateLimitFilter.class));

        PasswordEncoder encoder = config.passwordEncoder();
        String hash = encoder.encode("correct-password");

        assertNotEquals("correct-password", hash);
        assertTrue(encoder.matches("correct-password", hash));
        assertFalse(encoder.matches("wrong-password", hash));
    }
}
