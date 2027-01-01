package com.shelflife.config;

import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.autoconfigure.mail.MailSenderAutoConfiguration;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.mail.javamail.JavaMailSenderImpl;

import java.util.Properties;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * Checks how application.yml turns the SMTP variables into mail settings.
 */
class MailConfigurationTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withInitializer(new ConfigDataApplicationContextInitializer())
            .withConfiguration(AutoConfigurations.of(MailSenderAutoConfiguration.class));

    @Test
    void mailSender_shouldExistWithoutAnyVariables() {
        runner.run(context -> assertNotNull(context.getBean(JavaMailSenderImpl.class)));
    }

    @Test
    void mailSender_shouldRequireStartTlsAndTimeOutByDefault() {
        runner.withPropertyValues("SMTP_HOST=smtp.example.com").run(context -> {
            JavaMailSenderImpl sender = context.getBean(JavaMailSenderImpl.class);
            Properties properties = sender.getJavaMailProperties();
            assertEquals("smtp.example.com", sender.getHost());
            assertEquals(587, sender.getPort());
            assertEquals("true", properties.getProperty("mail.smtp.starttls.enable"));
            assertEquals("true", properties.getProperty("mail.smtp.starttls.required"));
            assertEquals("true", properties.getProperty("mail.smtp.ssl.checkserveridentity"));
            assertEquals("false", properties.getProperty("mail.smtp.ssl.enable"));
            assertEquals("10000", properties.getProperty("mail.smtp.connectiontimeout"));
            assertEquals("10000", properties.getProperty("mail.smtp.timeout"));
            assertEquals("10000", properties.getProperty("mail.smtp.writetimeout"));
        });
    }

    @Test
    void implicitTls_shouldBePossibleToTurnOn() {
        runner.withPropertyValues("SMTP_HOST=smtp.example.com", "SMTP_PORT=465", "SMTP_IMPLICIT_TLS=true").run(context -> {
            JavaMailSenderImpl sender = context.getBean(JavaMailSenderImpl.class);
            assertEquals(465, sender.getPort());
            assertEquals("true", sender.getJavaMailProperties().getProperty("mail.smtp.ssl.enable"));
            assertEquals("true", sender.getJavaMailProperties().getProperty("mail.smtp.ssl.checkserveridentity"));
        });
    }

    @Test
    void startTls_shouldBePossibleToTurnOff() {
        runner.withPropertyValues("SMTP_HOST=localhost", "SMTP_STARTTLS=false").run(context -> {
            Properties properties = context.getBean(JavaMailSenderImpl.class).getJavaMailProperties();
            assertEquals("false", properties.getProperty("mail.smtp.starttls.enable"));
            assertEquals("false", properties.getProperty("mail.smtp.starttls.required"));
        });
    }
}
