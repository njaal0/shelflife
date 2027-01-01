package com.shelflife.service;

import com.shelflife.repository.PasswordResetTokenRepository;
import com.shelflife.repository.RefreshTokenRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Duration;
import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class RefreshTokenCleanupServiceTest {

    @Mock
    private RefreshTokenRepository refreshTokenRepository;

    @Mock
    private PasswordResetTokenRepository resetTokenRepository;

    @InjectMocks
    private RefreshTokenCleanupService cleanupService;

    @Test
    void purgeExpiredTokens_deletesTokensExpiredMoreThanADayAgo() {
        when(refreshTokenRepository.deleteByExpiresAtBefore(any())).thenReturn(3);

        cleanupService.purgeExpiredTokens();

        ArgumentCaptor<LocalDateTime> cutoffCaptor = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(refreshTokenRepository).deleteByExpiresAtBefore(cutoffCaptor.capture());
        verify(resetTokenRepository).deleteByExpiresAtBefore(cutoffCaptor.getValue());

        LocalDateTime expectedCutoff = LocalDateTime.now().minusDays(1);
        Duration drift = Duration.between(cutoffCaptor.getValue(), expectedCutoff).abs();
        assertTrue(drift.getSeconds() < 5, "cutoff should be ~1 day before now");
    }
}
