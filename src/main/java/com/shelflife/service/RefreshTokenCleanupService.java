package com.shelflife.service;

import com.shelflife.repository.PasswordResetTokenRepository;
import com.shelflife.repository.RefreshTokenRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;

/**
 * Periodically purges refresh and password reset tokens that are no longer usable, so the
 * tables don't grow unbounded as tokens are rotated on every refresh.
 */
@Slf4j
@Service
public class RefreshTokenCleanupService {

    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordResetTokenRepository resetTokenRepository;

    /**
     * Creates the cleanup job.
     *
     * @param refreshTokenRepository refresh tokens to purge
     * @param resetTokenRepository password reset tokens to purge
     */
    public RefreshTokenCleanupService(RefreshTokenRepository refreshTokenRepository,
                                      PasswordResetTokenRepository resetTokenRepository) {
        this.refreshTokenRepository = refreshTokenRepository;
        this.resetTokenRepository = resetTokenRepository;
    }

    /**
     * Deletes tokens that expired more than a day ago. The grace period is just a safety
     * margin against clock skew between instances; a token can't be used again the instant
     * it expires regardless of this job.
     */
    @Scheduled(cron = "0 0 3 * * *")
    @Transactional
    public void purgeExpiredTokens() {
        LocalDateTime cutoff = LocalDateTime.now().minusDays(1);
        int refreshTokens = refreshTokenRepository.deleteByExpiresAtBefore(cutoff);
        int resetTokens = resetTokenRepository.deleteByExpiresAtBefore(cutoff);
        if (refreshTokens > 0 || resetTokens > 0) {
            log.info("Purged {} expired refresh token(s) and {} expired password reset token(s)",
                    refreshTokens, resetTokens);
        }
    }
}
