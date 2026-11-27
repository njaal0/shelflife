package com.shelflife.repository;

import com.shelflife.model.User;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface UserRepository extends JpaRepository<User, String> {
	Optional<User> findByEmail(String email);

	Optional<User> findByEmailNormalized(String emailNormalized);
}
