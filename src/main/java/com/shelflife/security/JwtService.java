package com.shelflife.security;

import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Date;

/**
 * Issues and verifies stateless HMAC-signed access tokens.
 *
 * <p>Refresh tokens are handled separately (as opaque, revocable, DB-backed values) by
 * {@link com.shelflife.service.AuthService} — only short-lived access tokens are JWTs.
 */
@Component
public class JwtService {

    private final SecretKey key;
    private final long accessTokenTtlMinutes;

    public JwtService(@Value("${jwt.secret}") String secret,
                       @Value("${jwt.access-token-ttl-minutes:60}") long accessTokenTtlMinutes) {
        if (secret == null || secret.isBlank()) {
            throw new IllegalStateException("jwt.secret must be configured");
        }
        this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.accessTokenTtlMinutes = accessTokenTtlMinutes;
    }

    /**
     * Generates a signed access token whose subject is the user id.
     *
     * @param userId authenticated user id
     * @return compact JWS string
     */
    public String generateAccessToken(String userId) {
        Instant now = Instant.now();
        return Jwts.builder()
                .subject(userId)
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plus(accessTokenTtlMinutes, ChronoUnit.MINUTES)))
                .signWith(key)
                .compact();
    }

    /**
     * Verifies signature and expiration, then returns the token's subject (user id).
     *
     * @param token compact JWS string
     * @return the user id the token was issued for
     * @throws JwtException if the token is malformed, expired, or has an invalid signature
     */
    public String parseSubject(String token) {
        return Jwts.parser()
                .verifyWith(key)
                .build()
                .parseSignedClaims(token)
                .getPayload()
                .getSubject();
    }

    public long getAccessTokenTtlSeconds() {
        return accessTokenTtlMinutes * 60;
    }
}
