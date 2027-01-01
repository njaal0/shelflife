package com.shelflife.repository;

import com.shelflife.model.RefreshToken;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.Optional;

public interface RefreshTokenRepository extends JpaRepository<RefreshToken, String> {
    Optional<RefreshToken> findByTokenHash(String tokenHash);

    /**
     * Revokes one token, unless it was revoked since it was read.
     *
     * @param id token record id
     * @param revokedAt time to store
     * @return 1 when this call revoked the token, otherwise 0
     */
    @Modifying
    @Query("UPDATE RefreshToken r SET r.revokedAt = :revokedAt WHERE r.id = :id AND r.revokedAt IS NULL")
    int revokeIfActive(@Param("id") String id, @Param("revokedAt") LocalDateTime revokedAt);

    /**
     * Revokes all of a user's tokens, ending every session once its access token expires.
     *
     * @param userId owner user id
     * @param revokedAt time to store
     * @return number of revoked tokens
     */
    @Modifying
    @Query("UPDATE RefreshToken r SET r.revokedAt = :revokedAt WHERE r.userId = :userId AND r.revokedAt IS NULL")
    int revokeAllForUser(@Param("userId") String userId, @Param("revokedAt") LocalDateTime revokedAt);

    @Modifying
    @Query("DELETE FROM RefreshToken r WHERE r.expiresAt < :cutoff")
    int deleteByExpiresAtBefore(@Param("cutoff") LocalDateTime cutoff);
}
