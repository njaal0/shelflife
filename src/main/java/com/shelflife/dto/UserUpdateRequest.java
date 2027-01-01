package com.shelflife.dto;

import com.shelflife.util.StorableText;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.ToString;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UserUpdateRequest {

    @Pattern(regexp = "(?s).*\\S.*", message = "Email must not be blank")
    @Email(message = "Email must be valid")
    @Size(max = 255, message = "Email must be at most 255 characters")
    private String email;

    @ToString.Exclude
    @Schema(description = "Current password. Required only when changing the email to a different address.")
    private String currentPassword;

    @StorableText(message = "Display name must not contain NUL characters")
    @Size(max = 100, message = "Display name must be at most 100 characters")
    private String displayName;

    @Min(value = 1, message = "Daily reading minutes must be between 1 and 1440")
    @Max(value = 1440, message = "Daily reading minutes must be between 1 and 1440")
    private Integer dailyReadingMinutes;
}
