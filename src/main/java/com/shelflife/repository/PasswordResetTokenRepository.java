package com.shelflife.repository;

import com.shelflife.model.PasswordResetToken;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.LocalDateTime;
import java.util.Optional;

/**
 * Persists outstanding password reset tokens, at most one per user.
 */
public interface PasswordResetTokenRepository extends JpaRepository<PasswordResetToken, String> {

    /**
     * Finds whose token this is, also when it has expired.
     *
     * @param tokenHash SHA-256 hash of the token
     * @return owner's user id when the token is outstanding
     */
    @Query("select t.userId from PasswordResetToken t where t.tokenHash = :tokenHash")
    Optional<String> findUserIdByTokenHash(String tokenHash);

    /**
     * Uses up a token. Of several simultaneous calls for one token, only one succeeds.
     *
     * @param tokenHash SHA-256 hash of the token
     * @param now current time
     * @return 1 when the token was valid, 0 when it is unknown, used or expired
     */
    @Modifying
    @Query("delete from PasswordResetToken t where t.tokenHash = :tokenHash and t.expiresAt > :now")
    int consume(String tokenHash, LocalDateTime now);

    /**
     * Invalidates a user's outstanding token, if any.
     *
     * @param userId owner user id
     * @return number of deleted tokens
     */
    @Modifying
    @Query("delete from PasswordResetToken t where t.userId = :userId")
    int invalidateForUser(String userId);

    /**
     * Deletes tokens that expired before the given time.
     *
     * @param cutoff expiry time to compare with
     * @return number of deleted tokens
     */
    @Modifying
    @Query("delete from PasswordResetToken t where t.expiresAt < :cutoff")
    int deleteByExpiresAtBefore(LocalDateTime cutoff);
}
