package com.shelflife.integration;

import com.jayway.jsonpath.JsonPath;
import com.shelflife.dto.AuthResponse;
import com.shelflife.dto.LoginRequest;
import com.shelflife.dto.PasswordChangeRequest;
import com.shelflife.dto.PasswordResetConfirmRequest;
import com.shelflife.dto.RegisterRequest;
import com.shelflife.dto.UserUpdateRequest;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.InvalidCredentialsException;
import com.shelflife.exception.InvalidRefreshTokenException;
import com.shelflife.security.OpaqueTokens;
import com.shelflife.service.AuthService;
import com.shelflife.service.PasswordService;
import com.shelflife.service.RefreshTokenCleanupService;
import com.shelflife.service.UserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Connection;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.after;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Exercises password reset and change against a real Postgres, with the mail server mocked.
 */
@SpringBootTest(properties = {
        "spring.mail.host=smtp.invalid",
        "app.mail.from=no-reply@example.com",
        "app.frontend-url=https://shelflife.example.com",
        "app.rate-limit.password.max-attempts=1000"
})
@AutoConfigureMockMvc
@ExtendWith(OutputCaptureExtension.class)
@EnabledIfEnvironmentVariable(named = TestDatabase.URL_VARIABLE, matches = ".+")
@ContextConfiguration(initializers = PersistenceIntegrationTest.TestDatabaseInitializer.class)
class PasswordIntegrationTest {

    private static final String OLD_PASSWORD = "correct-password";
    private static final String NEW_PASSWORD = "another-password";
    private static final Pattern LINK =
            Pattern.compile("https://shelflife\\.example\\.com/reset-password#token=([A-Za-z0-9_-]{43})\\s");

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private AuthService authService;
    @Autowired
    private PasswordService passwordService;
    @Autowired
    private UserService userService;
    @Autowired
    private RefreshTokenCleanupService cleanupService;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private TransactionTemplate transaction;

    @MockBean
    private JavaMailSender mailSender;

    private String email;
    private String userId;
    private AuthResponse session;

    @BeforeEach
    void setUp() {
        jdbc.execute((Connection connection) -> {
            TestDatabase.requireTestDatabase(connection);
            return null;
        });
        jdbc.execute("TRUNCATE users CASCADE");
        // Reset emails are limited per address, and the count outlives a single test.
        email = UUID.randomUUID() + "@example.com";
        session = authService.register(RegisterRequest.builder().email(email).password(OLD_PASSWORD).build());
        userId = jdbc.queryForObject("SELECT id FROM users WHERE email = ?", String.class, email);
    }

    @Test
    void reset_shouldReplaceThePasswordAndEndAllSessions(CapturedOutput output) throws Exception {
        mockMvc.perform(post("/api/auth/password-reset/request")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email.toUpperCase() + "\"}"))
                .andExpect(status().isAccepted())
                .andExpect(content().string(""));
        String token = emailedToken();
        assertEquals(OpaqueTokens.hash(token), jdbc.queryForObject(
                "SELECT token_hash FROM password_reset_tokens WHERE user_id = ?", String.class, userId));

        mockMvc.perform(post("/api/auth/password-reset/confirm")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(confirmBody(token)))
                .andExpect(status().isNoContent());

        assertThrows(InvalidRefreshTokenException.class, () -> authService.refresh(session.getRefreshToken()));
        assertThrows(InvalidCredentialsException.class, () -> login(OLD_PASSWORD));
        assertNotNull(login(NEW_PASSWORD).getRefreshToken());

        mockMvc.perform(post("/api/auth/password-reset/confirm")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(confirmBody(token)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_RESET_TOKEN"));
        assertFalse(output.getAll().contains(token));
    }

    @Test
    void request_shouldAnswerTheSameForAnUnknownAddress() throws Exception {
        mockMvc.perform(post("/api/auth/password-reset/request")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"unknown@example.com\"}"))
                .andExpect(status().isAccepted())
                .andExpect(content().string(""));

        verify(mailSender, after(300).never()).send(any(SimpleMailMessage.class));
        assertEquals(0, resetTokens());
    }

    @Test
    void request_shouldNotFailWhenTheMailServerDoes() throws Exception {
        doThrow(new MailSendException("down")).when(mailSender).send(any(SimpleMailMessage.class));

        mockMvc.perform(post("/api/auth/password-reset/request")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\"}"))
                .andExpect(status().isAccepted());

        verify(mailSender, timeout(5000)).send(any(SimpleMailMessage.class));
    }

    @Test
    void confirm_shouldRejectExpiredToken() {
        String token = requestToken();
        jdbc.update("UPDATE password_reset_tokens SET expires_at = now()::timestamp - interval '2 days'");

        assertInvalidToken(token);
        assertNotNull(login(OLD_PASSWORD));

        cleanupService.purgeExpiredTokens();
        assertEquals(0, resetTokens());
    }

    @Test
    void request_shouldReplaceTheOlderToken() {
        String older = requestToken();
        clearInvocations(mailSender);
        String newer = requestToken();

        assertInvalidToken(older);
        confirm(newer, NEW_PASSWORD);
        assertNotNull(login(NEW_PASSWORD));
    }

    @Test
    void confirm_shouldSucceedOnlyOnceWhenSimultaneous() {
        String token = requestToken();

        // Holding the user row makes all confirms read the token before any can use it up.
        List<CompletableFuture<String>> confirms = transaction.execute(status -> {
            jdbc.queryForList("SELECT id FROM users WHERE id = ? FOR UPDATE", userId);
            List<CompletableFuture<String>> started = IntStream.range(0, 2)
                    .mapToObj(i -> CompletableFuture.supplyAsync(() -> {
                        try {
                            confirm(token, "password-number-" + i);
                            return "password-number-" + i;
                        } catch (CodedStatusException ex) {
                            return ex.getCode();
                        }
                    }, runnable -> new Thread(runnable).start()))
                    .toList();
            awaitBlockedStatements(2);
            return started;
        });
        List<String> results = confirms.stream().map(f -> f.orTimeout(30, TimeUnit.SECONDS).join()).toList();

        assertEquals(1, results.stream().filter("INVALID_RESET_TOKEN"::equals).count(), results.toString());
        String winner = results.stream().filter(r -> !"INVALID_RESET_TOKEN".equals(r)).findFirst().orElseThrow();
        assertNotNull(login(winner));
    }

    @Test
    void changePassword_shouldKeepOnlyTheNewSession() throws Exception {
        String token = requestToken();
        AuthResponse otherSession = login(OLD_PASSWORD);

        String body = mockMvc.perform(put("/api/users/me/password")
                        .header("Authorization", "Bearer " + session.getAccessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"" + OLD_PASSWORD + "\",\"newPassword\":\"" + NEW_PASSWORD + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        assertThrows(InvalidRefreshTokenException.class, () -> authService.refresh(session.getRefreshToken()));
        assertThrows(InvalidRefreshTokenException.class, () -> authService.refresh(otherSession.getRefreshToken()));
        String newRefreshToken = JsonPath.read(body, "$.refreshToken");
        assertNotNull(authService.refresh(newRefreshToken).getAccessToken());
        assertNotNull(login(NEW_PASSWORD));
        assertInvalidToken(token);
    }

    @Test
    void changePassword_shouldRejectWrongCurrentPasswordAsBadRequest() throws Exception {
        mockMvc.perform(put("/api/users/me/password")
                        .header("Authorization", "Bearer " + session.getAccessToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"guess\",\"newPassword\":\"" + NEW_PASSWORD + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_CURRENT_PASSWORD"));

        assertNotNull(authService.refresh(session.getRefreshToken()));
    }

    @Test
    void emailChange_shouldNeedThePasswordAndInvalidateTheResetToken() {
        String token = requestToken();
        String newEmail = UUID.randomUUID() + "@example.com";

        CodedStatusException ex = assertThrows(CodedStatusException.class, () -> userService.updateProfile(userId,
                UserUpdateRequest.builder().email(newEmail).build()));
        assertEquals("INVALID_CURRENT_PASSWORD", ex.getCode());
        assertEquals(1, resetTokens());

        userService.updateProfile(userId,
                UserUpdateRequest.builder().email(newEmail).currentPassword(OLD_PASSWORD).build());

        assertInvalidToken(token);
    }

    @Test
    void request_shouldNotUseAnAddressThatIsBeingChanged() {
        transaction.executeWithoutResult(status -> {
            userService.updateProfile(userId, UserUpdateRequest.builder()
                    .email(UUID.randomUUID() + "@example.com").currentPassword(OLD_PASSWORD).build());
            passwordService.requestReset(email);
            awaitBlockedStatements(1);
        });

        verify(mailSender, after(300).never()).send(any(SimpleMailMessage.class));
        assertEquals(0, resetTokens());
    }

    @Test
    void refreshDuringReset_shouldNotSurviveIt() {
        String token = requestToken();

        CompletableFuture<Boolean> refresh = transaction.execute(status -> {
            confirm(token, NEW_PASSWORD);
            CompletableFuture<Boolean> started = CompletableFuture.supplyAsync(() -> {
                try {
                    authService.refresh(session.getRefreshToken());
                    return true;
                } catch (InvalidRefreshTokenException ex) {
                    return false;
                }
            });
            awaitBlockedStatements(1);
            return started;
        });

        assertFalse(refresh.orTimeout(30, TimeUnit.SECONDS).join());
        assertEquals(0, activeRefreshTokens());
    }

    @Test
    void loginWithOldPasswordDuringReset_shouldFail() {
        String token = requestToken();

        CompletableFuture<Boolean> login = transaction.execute(status -> {
            confirm(token, NEW_PASSWORD);
            CompletableFuture<Boolean> started = CompletableFuture.supplyAsync(() -> {
                try {
                    login(OLD_PASSWORD);
                    return true;
                } catch (InvalidCredentialsException ex) {
                    return false;
                }
            });
            awaitBlockedStatements(1);
            return started;
        });

        assertFalse(login.orTimeout(30, TimeUnit.SECONDS).join());
        assertEquals(0, activeRefreshTokens());
    }

    private String requestToken() {
        passwordService.requestReset(email);
        return emailedToken();
    }

    private String emailedToken() {
        ArgumentCaptor<SimpleMailMessage> captor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender, timeout(5000)).send(captor.capture());
        Matcher matcher = LINK.matcher(captor.getValue().getText());
        assertTrue(matcher.find());
        return matcher.group(1);
    }

    private void confirm(String token, String newPassword) {
        passwordService.confirmReset(new PasswordResetConfirmRequest(token, newPassword));
    }

    private String confirmBody(String token) {
        return "{\"token\":\"" + token + "\",\"newPassword\":\"" + NEW_PASSWORD + "\"}";
    }

    private AuthResponse login(String password) {
        return authService.login(LoginRequest.builder().email(email).password(password).build());
    }

    private void assertInvalidToken(String token) {
        CodedStatusException ex = assertThrows(CodedStatusException.class, () -> confirm(token, "never-stored"));
        assertEquals("INVALID_RESET_TOKEN", ex.getCode());
    }

    private int resetTokens() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM password_reset_tokens", Integer.class);
    }

    private int activeRefreshTokens() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM refresh_tokens WHERE revoked_at IS NULL", Integer.class);
    }

    private void awaitBlockedStatements(int count) {
        TestDatabase.awaitBlockedStatements(jdbc, count);
    }
}
