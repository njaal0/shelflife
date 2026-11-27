package com.shelflife.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shelflife.dto.AuthResponse;
import com.shelflife.dto.LoginRequest;
import com.shelflife.dto.RefreshTokenRequest;
import com.shelflife.dto.RegisterRequest;
import com.shelflife.exception.InvalidCredentialsException;
import com.shelflife.filter.JwtAuthFilter;
import com.shelflife.service.AuthService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(AuthController.class)
@AutoConfigureMockMvc(addFilters = false)
class AuthControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockBean
    private AuthService authService;

    @MockBean
    private JwtAuthFilter jwtAuthFilter;

    @Test
    void register_shouldValidatePayload() throws Exception {
        RegisterRequest request = RegisterRequest.builder()
                .email("not-an-email")
                .password("short")
                .build();

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
    }

    @Test
    void register_shouldReturnTokensOnSuccess() throws Exception {
        RegisterRequest request = RegisterRequest.builder()
                .email("new@example.com")
                .password("correct-password")
                .build();

        when(authService.register(any(RegisterRequest.class))).thenReturn(
                AuthResponse.builder().accessToken("access").refreshToken("refresh").tokenType("Bearer").expiresInSeconds(3600).build());

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.accessToken").value("access"))
                .andExpect(jsonPath("$.refreshToken").value("refresh"));
    }

    @Test
    void login_shouldReturnUnauthorizedOnInvalidCredentials() throws Exception {
        LoginRequest request = LoginRequest.builder().email("u1@example.com").password("wrong").build();

        when(authService.login(any(LoginRequest.class))).thenThrow(new InvalidCredentialsException());

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));
    }

    @Test
    void refresh_shouldReturnNewTokenPair() throws Exception {
        RefreshTokenRequest request = RefreshTokenRequest.builder().refreshToken("raw-token").build();

        when(authService.refresh("raw-token")).thenReturn(
                AuthResponse.builder().accessToken("new-access").refreshToken("new-refresh").tokenType("Bearer").expiresInSeconds(3600).build());

        mockMvc.perform(post("/api/auth/refresh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").value("new-access"));
    }

    @Test
    void logout_shouldReturnNoContent() throws Exception {
        RefreshTokenRequest request = RefreshTokenRequest.builder().refreshToken("raw-token").build();

        mockMvc.perform(post("/api/auth/logout")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isNoContent());
    }
}
