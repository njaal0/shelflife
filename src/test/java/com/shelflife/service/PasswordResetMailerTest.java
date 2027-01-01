package com.shelflife.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mock.env.MockEnvironment;

import java.net.ConnectException;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

@ExtendWith(OutputCaptureExtension.class)
class PasswordResetMailerTest {

    private static final String LINK = "https://shelflife.example.com/reset-password#token=raw-token";

    private final JavaMailSender mailSender = mock(JavaMailSender.class);

    @Test
    void sendResetLink_shouldEmailTheLink(CapturedOutput output) {
        PasswordResetMailer mailer = mailer("prod", "smtp.example.com", "https://shelflife.example.com/");

        mailer.sendResetLink("user-1", "reader@example.com", "raw-token");

        ArgumentCaptor<SimpleMailMessage> captor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender).send(captor.capture());
        SimpleMailMessage message = captor.getValue();
        assertEquals("no-reply@example.com", message.getFrom());
        assertArrayEquals(new String[]{"reader@example.com"}, message.getTo());
        assertTrue(message.getText().contains("\n" + LINK + "\n"));
        assertTrue(message.getText().contains("30 minutes"));
        assertFalse(output.getAll().contains("raw-token"));
    }

    @Test
    void sendResetLink_shouldLogFailuresWithoutTheLink(CapturedOutput output) {
        doThrow(new MailSendException(Map.of(new Object(), new IllegalStateException("554 blocked: " + LINK))))
                .when(mailSender).send(any(SimpleMailMessage.class));
        PasswordResetMailer mailer = mailer("prod", "smtp.example.com", "https://shelflife.example.com");

        mailer.sendResetLink("user-1", "reader@example.com", "raw-token");

        assertTrue(output.getAll().contains("user-1: MailSendException > IllegalStateException"));
        assertFalse(output.getAll().contains("raw-token"));
    }

    @Test
    void sendResetLink_shouldNameTheCauseOfConnectionFailures(CapturedOutput output) {
        doThrow(new MailSendException("failed", new ConnectException("refused")))
                .when(mailSender).send(any(SimpleMailMessage.class));

        mailer("prod", "smtp.example.com", "https://shelflife.example.com")
                .sendResetLink("user-1", "reader@example.com", "raw-token");

        assertTrue(output.getAll().contains("MailSendException > ConnectException"));
    }

    @Test
    void localProfile_shouldLogTheLinkWhenThereIsNoSmtpHost(CapturedOutput output) {
        PasswordResetMailer mailer = new PasswordResetMailer(
                mailSender, environment("local"), "", "", "http://localhost:3000", 30);

        mailer.sendResetLink("user-1", "reader@example.com", "raw-token");

        assertTrue(mailer.isAvailable());
        assertTrue(output.getAll().contains("http://localhost:3000/reset-password#token=raw-token"));
        verifyNoInteractions(mailSender);
    }

    @Test
    void localProfile_shouldSendEmailWhenThereIsAnSmtpHost(CapturedOutput output) {
        mailer("local", "smtp.example.com", "http://localhost:3000")
                .sendResetLink("user-1", "reader@example.com", "raw-token");

        verify(mailSender).send(any(SimpleMailMessage.class));
        assertFalse(output.getAll().contains("raw-token"));
    }

    @ParameterizedTest
    @CsvSource({
            "'', no-reply@example.com, https://shelflife.example.com, SMTP_HOST",
            "smtp.example.com, '', https://shelflife.example.com, APP_MAIL_FROM",
            "smtp.example.com, no-reply@example.com, '', APP_FRONTEND_URL",
            "smtp.example.com, no-reply@example.com, shelflife.example.com, APP_FRONTEND_URL",
            "smtp.example.com, no-reply@example.com, https://shelflife.example.com/#/, APP_FRONTEND_URL"
    })
    void incompleteConfiguration_shouldMakeResetUnavailable(String host, String from, String frontendUrl,
                                                            String variable, CapturedOutput output) {
        PasswordResetMailer mailer = new PasswordResetMailer(
                mailSender, environment("prod"), host, from, frontendUrl, 30);

        assertFalse(mailer.isAvailable());
        assertTrue(output.getAll().contains(variable));
    }

    private PasswordResetMailer mailer(String profile, String host, String frontendUrl) {
        return new PasswordResetMailer(
                mailSender, environment(profile), host, "no-reply@example.com", frontendUrl, 30);
    }

    private MockEnvironment environment(String profile) {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles(profile);
        return environment;
    }
}
