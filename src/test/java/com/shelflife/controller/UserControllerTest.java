package com.shelflife.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shelflife.dto.AuthResponse;
import com.shelflife.dto.UserResponse;
import com.shelflife.dto.UserUpdateRequest;
import com.shelflife.exception.CodedStatusException;
import com.shelflife.exception.ErrorCodes;
import com.shelflife.filter.JwtAuthFilter;
import com.shelflife.security.ClientIpResolver;
import com.shelflife.service.PasswordService;
import com.shelflife.service.UserService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(UserController.class)
@AutoConfigureMockMvc(addFilters = false)
@Import(ClientIpResolver.class)
class UserControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockBean
    private UserService userService;

    @MockBean
    private PasswordService passwordService;

    @MockBean
    private JwtAuthFilter jwtAuthFilter;

    @Test
    void getMyProfile_shouldReturnProfile() throws Exception {
        UserResponse response = UserResponse.builder()
                .id("uid-1")
                .email("u1@example.com")
                .displayName("User One")
                .build();

        when(userService.getProfile("uid-1")).thenReturn(response);

        mockMvc.perform(get("/api/users/me")
                        .principal(() -> "uid-1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value("uid-1"))
                .andExpect(jsonPath("$.email").value("u1@example.com"));
    }

    @Test
    void updateMyProfile_shouldValidatePayload() throws Exception {
        UserUpdateRequest request = UserUpdateRequest.builder()
                .email("not-an-email")
                .build();

        mockMvc.perform(put("/api/users/me")
                        .principal(() -> "uid-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
    }

    @Test
    void updateMyProfile_shouldReturnUpdatedProfile() throws Exception {
        UserUpdateRequest request = UserUpdateRequest.builder()
                .email("u1@example.com")
                .displayName("User One")
                .build();

        UserResponse response = UserResponse.builder()
                .id("uid-1")
                .email("u1@example.com")
                .displayName("User One")
                .build();

        when(userService.updateProfile(eq("uid-1"), any(UserUpdateRequest.class))).thenReturn(response);

        mockMvc.perform(put("/api/users/me")
                        .principal(() -> "uid-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.displayName").value("User One"));
    }

    @Test
    void deleteMyAccount_shouldReturnNoContent() throws Exception {
        doNothing().when(userService).deleteAccount("uid-1");

                mockMvc.perform(delete("/api/users/me")
                                                .principal(() -> "uid-1"))
                .andExpect(status().isNoContent());
    }

    @Test
    void updateMyProfile_shouldRejectDailyReadingMinutesOutOfRange() throws Exception {
        for (int minutes : new int[]{0, 1441}) {
            mockMvc.perform(put("/api/users/me")
                            .principal(() -> "uid-1")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"dailyReadingMinutes\":" + minutes + "}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.validationErrors.dailyReadingMinutes").exists());
        }
    }

    @Test
    void updateMyProfile_shouldAcceptDailyReadingMinutesAtTheLimits() throws Exception {
        for (int minutes : new int[]{1, 1440}) {
            mockMvc.perform(put("/api/users/me")
                            .principal(() -> "uid-1")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"dailyReadingMinutes\":" + minutes + "}"))
                    .andExpect(status().isOk());
        }
    }

    @Test
    void updateMyProfile_shouldRejectBlankEmail() throws Exception {
        for (String email : new String[]{"", "   "}) {
            mockMvc.perform(put("/api/users/me")
                            .principal(() -> "uid-1")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"email\":\"" + email + "\"}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                    .andExpect(jsonPath("$.validationErrors.email").exists());
        }
    }

    @Test
    void updateMyProfile_shouldAcceptNullEmail() throws Exception {
        mockMvc.perform(put("/api/users/me")
                        .principal(() -> "uid-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":null,\"displayName\":\"User One\"}"))
                .andExpect(status().isOk());
    }

    @Test
    void changeMyPassword_shouldReturnNewTokens() throws Exception {
        when(passwordService.changePassword(eq("uid-1"), any()))
                .thenReturn(AuthResponse.builder().accessToken("access").refreshToken("refresh").build());

        mockMvc.perform(put("/api/users/me/password")
                        .principal(() -> "uid-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"old-password\",\"newPassword\":\"new-password\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").value("access"))
                .andExpect(jsonPath("$.refreshToken").value("refresh"));
    }

    @Test
    void changeMyPassword_shouldReturnBadRequestForWrongCurrentPassword() throws Exception {
        when(passwordService.changePassword(eq("uid-1"), any())).thenThrow(
                new CodedStatusException(HttpStatus.BAD_REQUEST, ErrorCodes.INVALID_CURRENT_PASSWORD, "Wrong"));

        mockMvc.perform(put("/api/users/me/password")
                        .principal(() -> "uid-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"guess\",\"newPassword\":\"new-password\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_CURRENT_PASSWORD"));
    }

    @Test
    void updateMyProfile_shouldLimitTheEmailToTheColumnLength() throws Exception {
        mockMvc.perform(put("/api/users/me")
                        .principal(() -> "uid-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + emailOfLength(256) + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.validationErrors.email").value("Email must be at most 255 characters"));
    }

    /**
     * Builds an address in a valid format, so that only its length can be wrong.
     */
    private String emailOfLength(int length) {
        String start = "x".repeat(64) + "@" + ("y".repeat(60) + ".").repeat(3);
        return start + "z".repeat(length - start.length());
    }
}
