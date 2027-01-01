package com.shelflife.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.DynamicUpdate;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Entity
// Write only changed columns, so overlapping updates to different fields do not undo each other.
@DynamicUpdate
@Table(name = "users")
public class User {

    /**
     * Not database-generated — assigned by {@code AuthService} at registration time.
     */
    @Id
    private String id;
    private String email;
    @Column(name = "email_normalized")
    private String emailNormalized;
    @Column(name = "password_hash")
    private String passwordHash;
    private String displayName;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    private LocalDateTime lastLoginAt;
    private Double wordsPerMinute;
    private Integer dailyReadingMinutes;
}
