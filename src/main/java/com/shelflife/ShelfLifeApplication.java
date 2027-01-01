package com.shelflife;

import io.swagger.v3.oas.annotations.OpenAPIDefinition;
import io.swagger.v3.oas.annotations.enums.SecuritySchemeType;
import io.swagger.v3.oas.annotations.info.Info;
import io.swagger.v3.oas.annotations.security.SecurityScheme;
import io.swagger.v3.oas.annotations.servers.Server;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * Entry point for the ShelfLife Spring Boot application.
 *
 * <p>API documentation is available at {@code /swagger-ui.html} and the raw OpenAPI spec
 * at {@code /v3/api-docs}.
 *
 * <p>All {@code /api/**} endpoints, except {@code /api/auth/**}, {@code GET /api/books/search} and
 * {@code GET /api/books/{googleBookId}/ratings}, require an access token supplied as a Bearer token
 * in the {@code Authorization} header. The backend issues these JWTs itself: obtain one from
 * {@code POST /api/auth/register} or {@code POST /api/auth/login}, and exchange the refresh token
 * that comes with it at {@code POST /api/auth/refresh} when it expires (after 1 hour by default).
 */
@SpringBootApplication
@EnableScheduling
@OpenAPIDefinition(
        info = @Info(
                title = "ShelfLife API",
                version = "1.0",
                description = "Personal bookshelf and reading planner API. "
                        + "Most endpoints require an access token as a Bearer token in the Authorization header. "
                        + "The auth endpoints (/api/auth), book search (GET /api/books/search) and community "
                        + "ratings (GET /api/books/{googleBookId}/ratings) are public."
        ),
        servers = @Server(url = "/", description = "Default server")
)
@SecurityScheme(
        name = "bearerAuth",
        type = SecuritySchemeType.HTTP,
        scheme = "bearer",
        bearerFormat = "JWT",
        description = "Provide the accessToken returned by POST /api/auth/login or /api/auth/register."
)
public class ShelfLifeApplication {

    public static void main(String[] args) {
        SpringApplication.run(ShelfLifeApplication.class, args);
    }
}
