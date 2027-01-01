package com.shelflife.service;

import com.shelflife.dto.UserResponse;
import com.shelflife.dto.UserUpdateRequest;
import com.shelflife.exception.DuplicateEmailException;
import com.shelflife.exception.UserNotFoundException;
import com.shelflife.model.User;
import com.shelflife.repository.BookEntryRepository;
import com.shelflife.repository.PasswordResetTokenRepository;
import com.shelflife.repository.ReadingTestRepository;
import com.shelflife.repository.UserRepository;
import com.shelflife.util.UniqueViolations;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.Locale;

/**
 * Handles local user lifecycle operations for authenticated principals.
 */
@Service
@RequiredArgsConstructor
public class UserService {

    private static final int MINUTES_PER_DAY = 1440;

    private final UserRepository userRepository;
    private final BookEntryRepository bookEntryRepository;
    private final ReadingTestRepository readingTestRepository;
    private final PasswordResetTokenRepository resetTokenRepository;
    private final CurrentPasswordVerifier currentPasswordVerifier;

    /**
     * Returns the authenticated user's profile.
     *
     * @param userId authenticated principal identifier
     * @return profile response payload
     */
    public UserResponse getProfile(String userId) {
        User user = getUserEntity(userId);
        return toResponse(user);
    }

    /**
     * Updates mutable profile fields for the authenticated user.
     *
     * <p>Changing the email requires the current password, because whoever controls the address can
     * reset the password. It also invalidates a reset link sent to the old address.
     *
     * @param userId authenticated principal identifier
     * @param request partial update request
     * @return updated profile response payload
     */
    @Transactional
    public UserResponse updateProfile(String userId, UserUpdateRequest request) {
        User user = request.getEmail() == null
                ? getUserEntity(userId)
                : userRepository.findByIdForUpdate(userId).orElseThrow(() -> new UserNotFoundException(userId));
        boolean emailChanged = false;

        if (request.getEmail() != null) {
            String normalizedEmail = normalizeEmail(request.getEmail());
            if (normalizedEmail == null) {
                // Email is the only login, so clearing it would lock the user out.
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Email must not be blank");
            }
            if (!normalizedEmail.equalsIgnoreCase(user.getEmail())) {
                currentPasswordVerifier.verify(user, request.getCurrentPassword());
                userRepository.findByEmailNormalized(normalizedEmail)
                        .filter(existing -> !existing.getId().equals(userId))
                        .ifPresent(existing -> {
                            throw new DuplicateEmailException();
                        });
                user.setEmail(normalizedEmail);
                user.setEmailNormalized(normalizedEmail);
                emailChanged = true;
            }
        }

        if (request.getDisplayName() != null) {
            user.setDisplayName(normalize(request.getDisplayName()));
        }

        if (request.getDailyReadingMinutes() != null) {
            user.setDailyReadingMinutes(request.getDailyReadingMinutes());
        }

        user.setUpdatedAt(LocalDateTime.now());
        User saved = saveProfile(user);
        if (emailChanged) {
            resetTokenRepository.invalidateForUser(userId);
        }
        return toResponse(saved);
    }

    /**
     * Stores the reading speed measured by the user's latest completed reading test.
     *
     * @param userId authenticated principal identifier
     * @param wordsPerMinute calibrated reading speed
     */
    public void saveWordsPerMinute(String userId, double wordsPerMinute) {
        if (userRepository.updateWordsPerMinute(userId, wordsPerMinute, LocalDateTime.now()) == 0) {
            throw new UserNotFoundException(userId);
        }
    }

    /**
     * Stores the user's daily reading commitment, capped at the number of minutes in a day.
     *
     * @param userId authenticated principal identifier
     * @param dailyReadingMinutes daily reading commitment in minutes
     */
    public void saveDailyReadingMinutes(String userId, int dailyReadingMinutes) {
        int cappedMinutes = Math.min(dailyReadingMinutes, MINUTES_PER_DAY);
        if (userRepository.updateDailyReadingMinutes(userId, cappedMinutes, LocalDateTime.now()) == 0) {
            throw new UserNotFoundException(userId);
        }
    }

    /**
     * Deletes the authenticated user and all associated books.
     *
     * <p>Locks the user first, like everything else that changes both the user and their data: in
     * another order, two such requests could each wait for the other.
     *
     * @param userId authenticated principal identifier
     */
    @Transactional
    public void deleteAccount(String userId) {
        User user = userRepository.findByIdForUpdate(userId)
                .orElseThrow(() -> new UserNotFoundException(userId));
        readingTestRepository.deleteByUserId(userId);
        bookEntryRepository.deleteByUserId(userId);
        userRepository.delete(user);
    }

    /**
     * Verifies a user exists locally.
     *
     * @param userId authenticated principal identifier
     */
    public void assertUserExists(String userId) {
        if (!userRepository.existsById(userId)) {
            throw new UserNotFoundException(userId);
        }
    }

    private User saveProfile(User user) {
        try {
            User saved = userRepository.save(user);
            userRepository.flush();
            return saved;
        } catch (DataIntegrityViolationException ex) {
            // A concurrent request can take the address after it was checked.
            if (UniqueViolations.isUniqueViolation(ex)) {
                throw new DuplicateEmailException();
            }
            throw ex;
        }
    }

    private User getUserEntity(String userId) {
        return userRepository.findById(userId)
                .orElseThrow(() -> new UserNotFoundException(userId));
    }

    private UserResponse toResponse(User user) {
        return UserResponse.builder()
                .id(user.getId())
                .email(user.getEmail())
                .displayName(user.getDisplayName())
                .createdAt(user.getCreatedAt())
                .updatedAt(user.getUpdatedAt())
                .lastLoginAt(user.getLastLoginAt())
                .totalBooks(bookEntryRepository.countByUserId(user.getId()))
                .wordsPerMinute(user.getWordsPerMinute())
                .dailyReadingMinutes(user.getDailyReadingMinutes())
                .build();
    }

    private String normalize(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private String normalizeEmail(String value) {
        String normalized = normalize(value);
        return normalized == null ? null : normalized.toLowerCase(Locale.ROOT);
    }
}
