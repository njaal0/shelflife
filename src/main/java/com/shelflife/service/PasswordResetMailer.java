package com.shelflife.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.mail.MailException;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Sends password reset links by email. Without an SMTP host, the {@code local} profile logs the
 * link instead, and any other profile has no password reset.
 */
@Slf4j
@Component
public class PasswordResetMailer {

    private final JavaMailSender mailSender;
    private final String from;
    private final String frontendUrl;
    private final long tokenTtlMinutes;
    private final boolean logLinks;
    private final boolean available;

    /**
     * Creates a mailer and warns when it cannot send anything.
     *
     * @param mailSender SMTP client
     * @param environment active Spring environment
     * @param smtpHost SMTP host; blank when email is not configured
     * @param from sender address
     * @param frontendUrl public address of the frontend, which the link leads to
     * @param tokenTtlMinutes how long a link works, as told to the recipient
     */
    public PasswordResetMailer(JavaMailSender mailSender,
                               Environment environment,
                               @Value("${spring.mail.host:}") String smtpHost,
                               @Value("${app.mail.from:}") String from,
                               @Value("${app.frontend-url:}") String frontendUrl,
                               @Value("${app.password-reset.token-ttl-minutes:30}") long tokenTtlMinutes) {
        this.mailSender = mailSender;
        this.from = from.trim();
        this.frontendUrl = frontendUrl.trim().replaceAll("/+$", "");
        this.tokenTtlMinutes = tokenTtlMinutes;
        this.logLinks = smtpHost.isBlank() && environment.acceptsProfiles(Profiles.of("local"));

        List<String> problems = new ArrayList<>();
        if (smtpHost.isBlank() && !logLinks) {
            problems.add("SMTP_HOST is not set");
        }
        if (this.from.isEmpty() && !logLinks) {
            problems.add("APP_MAIL_FROM is not set");
        }
        if (!isWebAddress(this.frontendUrl)) {
            problems.add("APP_FRONTEND_URL is not an http(s) address");
        }
        this.available = problems.isEmpty();
        if (!available) {
            log.warn("Password reset is unavailable: {}", String.join(", ", problems));
        }
    }

    /**
     * Tells whether reset links can be delivered at all.
     *
     * @return false when email is not configured
     */
    public boolean isAvailable() {
        return available;
    }

    /**
     * Sends a reset link. A failure is logged, without the link, and not reported to the caller.
     *
     * @param userId recipient's user id, for the log
     * @param email recipient address
     * @param token raw reset token
     */
    public void sendResetLink(String userId, String email, String token) {
        // In the fragment, the token stays out of server logs and Referer headers.
        String link = frontendUrl + "/reset-password#token=" + token;
        if (logLinks) {
            log.info("No SMTP host is configured. Password reset link for {}: {}", email, link);
            return;
        }

        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(email);
        message.setSubject("Reset your ShelfLife password");
        message.setText("""
                Hi,

                Someone asked to reset the password for your ShelfLife account. To choose a new one, open this link:

                %s

                It works once, for the next %d minutes.

                If this wasn't you, you can ignore this email. Your password stays the same.

                Happy reading,
                ShelfLife
                """.formatted(link, tokenTtlMinutes));
        try {
            mailSender.send(message);
        } catch (MailException ex) {
            log.error("Could not send the password reset email for user {}: {}", userId, describe(ex));
        }
    }

    /**
     * Names the exceptions only: a mail server's message can quote the email, including the link.
     */
    private String describe(MailException ex) {
        List<String> names = new ArrayList<>();
        Throwable current = ex;
        if (ex instanceof MailSendException sendException && sendException.getMessageExceptions().length > 0) {
            names.add(ex.getClass().getSimpleName());
            current = sendException.getMessageExceptions()[0];
        }
        while (current != null) {
            names.add(current.getClass().getSimpleName());
            current = current.getCause();
        }
        return String.join(" > ", names);
    }

    private boolean isWebAddress(String value) {
        try {
            URI uri = URI.create(value);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            return (scheme.equals("http") || scheme.equals("https"))
                    && uri.getHost() != null
                    && uri.getQuery() == null
                    && uri.getFragment() == null;
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }
}
