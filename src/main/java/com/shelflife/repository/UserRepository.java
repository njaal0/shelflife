package com.shelflife.repository;

import com.shelflife.model.User;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Optional;

public interface UserRepository extends JpaRepository<User, String> {
	Optional<User> findByEmail(String email);

	Optional<User> findByEmailNormalized(String emailNormalized);

	/**
	 * Loads a user and locks the row until the transaction ends, so that changes to credentials and
	 * tokens of one user happen one after the other.
	 *
	 * @param id user id
	 * @return the user when present
	 */
	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select u from User u where u.id = :id")
	Optional<User> findByIdForUpdate(String id);

	/**
	 * Like {@link #findByIdForUpdate}, by email address.
	 *
	 * @param emailNormalized trimmed, lowercase email address
	 * @return the user when present
	 */
	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select u from User u where u.emailNormalized = :emailNormalized")
	Optional<User> findByEmailNormalizedForUpdate(String emailNormalized);

	/**
	 * Sets only the user's reading speed, leaving concurrent edits to other fields intact.
	 *
	 * <p>Like the other bulk updates here, this does not refresh a {@link User} already loaded in
	 * the current transaction.
	 *
	 * @param id user id
	 * @param wordsPerMinute reading speed to store
	 * @param updatedAt modification time to store
	 * @return number of updated rows; 0 when the user does not exist
	 */
	@Transactional
	@Modifying
	@Query("update User u set u.wordsPerMinute = :wordsPerMinute, u.updatedAt = :updatedAt where u.id = :id")
	int updateWordsPerMinute(String id, Double wordsPerMinute, LocalDateTime updatedAt);

	/**
	 * Sets only the user's daily reading minutes, leaving concurrent edits to other fields intact.
	 *
	 * @param id user id
	 * @param dailyReadingMinutes daily reading commitment to store
	 * @param updatedAt modification time to store
	 * @return number of updated rows; 0 when the user does not exist
	 */
	@Transactional
	@Modifying
	@Query("update User u set u.dailyReadingMinutes = :dailyReadingMinutes, u.updatedAt = :updatedAt where u.id = :id")
	int updateDailyReadingMinutes(String id, Integer dailyReadingMinutes, LocalDateTime updatedAt);

	/**
	 * Sets only the user's last login time, leaving concurrent edits to other fields intact, and only
	 * if the password is still the one that was checked.
	 *
	 * @param id user id
	 * @param passwordHash hash the login was checked against
	 * @param lastLoginAt login time to store
	 * @return number of updated rows; 0 when the user does not exist or the password changed
	 */
	@Transactional
	@Modifying
	@Query("update User u set u.lastLoginAt = :lastLoginAt where u.id = :id and u.passwordHash = :passwordHash")
	int updateLastLoginAt(String id, String passwordHash, LocalDateTime lastLoginAt);
}
