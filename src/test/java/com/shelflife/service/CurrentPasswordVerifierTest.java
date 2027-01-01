package com.shelflife.service;

import com.shelflife.exception.CodedStatusException;
import com.shelflife.model.User;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class CurrentPasswordVerifierTest {

    private final PasswordEncoder passwordEncoder = new BCryptPasswordEncoder(4);
    private final CurrentPasswordVerifier verifier = new CurrentPasswordVerifier(passwordEncoder, 2, 60);
    private final User user = User.builder().id("user-1").passwordHash(passwordEncoder.encode("correct")).build();

    @Test
    void verify_shouldRejectMissingAndWrongPasswords() {
        assertError(400, "INVALID_CURRENT_PASSWORD", user, null);
        assertError(400, "INVALID_CURRENT_PASSWORD", user, "");
        assertError(400, "INVALID_CURRENT_PASSWORD", user, "guess");
        assertError(400, "INVALID_CURRENT_PASSWORD", User.builder().id("no-password").build(), "guess");
    }

    @Test
    void verify_shouldLimitGuessesPerUser() {
        assertError(400, "INVALID_CURRENT_PASSWORD", user, "guess 1");
        assertError(400, "INVALID_CURRENT_PASSWORD", user, "guess 2");

        assertError(429, "RATE_LIMITED", user, "correct");

        User other = User.builder().id("user-2").passwordHash(user.getPasswordHash()).build();
        assertDoesNotThrow(() -> verifier.verify(other, "correct"));
    }

    @Test
    void verify_shouldNotCountCorrectPasswords() {
        for (int i = 0; i < 5; i++) {
            assertDoesNotThrow(() -> verifier.verify(user, "correct"));
        }
    }

    private void assertError(int status, String code, User target, String password) {
        CodedStatusException ex = assertThrows(CodedStatusException.class, () -> verifier.verify(target, password));
        assertEquals(status, ex.getStatusCode().value());
        assertEquals(code, ex.getCode());
    }
}
