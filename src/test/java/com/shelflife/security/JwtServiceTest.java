package com.shelflife.security;

import io.jsonwebtoken.security.WeakKeyException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class JwtServiceTest {

    private static final String SECRET = "a-sufficiently-long-jwt-signing-secret-32+";

    @Test
    void generateAccessToken_shouldRoundTripSubject() {
        JwtService jwtService = new JwtService(SECRET, 60);

        String token = jwtService.generateAccessToken("user-1");

        assertEquals("user-1", jwtService.parseSubject(token));
    }

    @Test
    void parseSubject_shouldRejectTokenSignedWithDifferentSecret() {
        JwtService signer = new JwtService(SECRET, 60);
        JwtService verifier = new JwtService("a-completely-different-32-char-plus-secret", 60);

        String token = signer.generateAccessToken("user-1");

        assertThrows(Exception.class, () -> verifier.parseSubject(token));
    }

    @Test
    void parseSubject_shouldRejectExpiredToken() {
        JwtService jwtService = new JwtService(SECRET, 0);

        String token = jwtService.generateAccessToken("user-1");

        assertThrows(Exception.class, () -> {
            Thread.sleep(5);
            jwtService.parseSubject(token);
        });
    }

    @Test
    void constructor_shouldRejectBlankSecret() {
        assertThrows(IllegalStateException.class, () -> new JwtService("", 60));
    }

    @Test
    void constructor_shouldRejectSecretTooShortForHmacSha256() {
        assertThrows(WeakKeyException.class, () -> new JwtService("too-short", 60));
    }

    @Test
    void getAccessTokenTtlSeconds_shouldConvertMinutesToSeconds() {
        JwtService jwtService = new JwtService(SECRET, 15);

        assertEquals(900, jwtService.getAccessTokenTtlSeconds());
        assertNotEquals(15, jwtService.getAccessTokenTtlSeconds());
    }
}
