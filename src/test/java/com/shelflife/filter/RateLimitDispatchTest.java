package com.shelflife.filter;

import com.shelflife.config.SecurityConfig;
import com.shelflife.controller.AuthController;
import com.shelflife.controller.SearchController;
import com.shelflife.controller.UserController;
import com.shelflife.security.ClientIpResolver;
import com.shelflife.security.JwtService;
import com.shelflife.service.AuthService;
import com.shelflife.service.BookService;
import com.shelflife.service.GoogleBooksService;
import com.shelflife.service.PasswordService;
import com.shelflife.service.UserService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.net.URI;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Sends requests through the real filter chain and dispatcher, so a request that reaches a
 * controller by an unusual spelling of its path is seen to be limited too.
 */
@WebMvcTest({AuthController.class, UserController.class, SearchController.class})
@Import({SecurityConfig.class, JwtAuthFilter.class, JwtService.class, ClientIpResolver.class})
@TestPropertySource(properties = {
        "jwt.secret=a-sufficiently-long-jwt-signing-secret-32+",
        "app.cors.allowed-origins=http://localhost:3000",
        "app.rate-limit.auth.max-attempts=2",
        "app.rate-limit.password.max-attempts=1",
        "app.rate-limit.search.max-attempts=1"
})
class RateLimitDispatchTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JwtService jwtService;

    @MockBean
    private AuthService authService;

    @MockBean
    private PasswordService passwordService;

    @MockBean
    private UserService userService;

    @MockBean
    private BookService bookService;

    @MockBean
    private GoogleBooksService googleBooksService;

    @ParameterizedTest
    @ValueSource(strings = {"/api/auth/%6cogin", "/api/auth/%6Cogin", "/%61pi/auth/login"})
    void encodedLoginPath_shouldShareTheLimitOfTheLoginEndpoint(String path) throws Exception {
        String client = "203.0.113." + Math.floorMod(path.hashCode(), 250);
        mockMvc.perform(login("/api/auth/login", client)).andExpect(status().isOk());
        mockMvc.perform(login(path, client)).andExpect(status().isOk());

        mockMvc.perform(login(path, client))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"));
        mockMvc.perform(login("/api/auth/login", client)).andExpect(status().isTooManyRequests());
        // Both spellings really reach the controller.
        verify(authService, times(2)).login(any());
    }

    @Test
    void register_shouldHaveItsOwnCount() throws Exception {
        for (int i = 0; i < 2; i++) {
            mockMvc.perform(login("/api/auth/login", "198.51.100.1")).andExpect(status().isOk());
        }

        mockMvc.perform(login("/api/auth/login", "198.51.100.1")).andExpect(status().isTooManyRequests());
        mockMvc.perform(login("/api/auth/register", "198.51.100.1")).andExpect(status().isCreated());
    }

    @Test
    void encodedPasswordPath_shouldShareTheLimitOfThePasswordEndpoint() throws Exception {
        mockMvc.perform(changePassword("/api/users/me/p%61ssword")).andExpect(status().isOk());

        mockMvc.perform(changePassword("/api/users/me/password")).andExpect(status().isTooManyRequests());
        verify(passwordService, times(1)).changePassword(eq("user-1"), any());
    }

    @Test
    void search_shouldBeLimitedWithoutAnAccount() throws Exception {
        mockMvc.perform(get("/api/books/search").param("title", "a")).andExpect(status().isOk());

        mockMvc.perform(get("/api/books/search").param("title", "b"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"));
        verify(googleBooksService, times(1)).searchBooks(any(), any(), any(), any(), any());
    }

    private MockHttpServletRequestBuilder changePassword(String path) {
        return put(URI.create(path))
                .header("Authorization", "Bearer " + jwtService.generateAccessToken("user-1"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"currentPassword\":\"old-password\",\"newPassword\":\"new-password\"}");
    }

    private MockHttpServletRequestBuilder login(String path, String client) {
        return post(URI.create(path))
                .with(request -> {
                    request.setRemoteAddr(client);
                    return request;
                })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"reader@example.com\",\"password\":\"correct-password\"}");
    }
}
