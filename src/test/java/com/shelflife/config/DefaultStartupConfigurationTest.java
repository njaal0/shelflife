package com.shelflife.config;

import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

class DefaultStartupConfigurationTest {

    @Test
    void startup_shouldFailFastWhenNoProfileAndCorsOriginsAreUnset() {
        // application.yml defines jwt.secret (as an empty-default placeholder), and
        // SpringApplicationBuilder#properties(...) is Boot's lowest-precedence source — below
        // application.yml — so it cannot override that key. A system property can.
        System.setProperty("jwt.secret", "a-sufficiently-long-jwt-signing-secret-32-plus");
        try {
            try (ConfigurableApplicationContext ignored = new SpringApplicationBuilder()
                    .sources(com.shelflife.ShelfLifeApplication.class)
                    .properties(
                            "spring.main.web-application-type=none",
                            "app.cors.allowed-origins=",
                            "spring.autoconfigure.exclude="
                                    + "org.springframework.boot.autoconfigure.jdbc.DataSourceAutoConfiguration,"
                                    + "org.springframework.boot.autoconfigure.orm.jpa.HibernateJpaAutoConfiguration,"
                                    + "org.springframework.boot.autoconfigure.flyway.FlywayAutoConfiguration"
                    )
                    .run()) {
                fail("Expected startup to fail when app.cors.allowed-origins is unset outside local profile");
            } catch (Exception ex) {
                String message = ex.getMessage() == null ? "" : ex.getMessage();
                Throwable cause = ex.getCause();
                while (cause != null) {
                    String causeMessage = cause.getMessage();
                    if (causeMessage != null) {
                        message = message + "\n" + causeMessage;
                    }
                    cause = cause.getCause();
                }

                assertTrue(
                        message.contains("app.cors.allowed-origins must contain at least one origin"),
                        "Startup error should mention missing CORS origins"
                );
            }
        } finally {
            System.clearProperty("jwt.secret");
        }
    }
}
