package com.shelflife.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

/**
 * Provides the threads that handle password reset requests after the response has been sent.
 */
@Configuration
public class PasswordResetExecutorConfig {

    /**
     * Creates a small pool with a bounded queue, so a slow mail server cannot use up memory or
     * database connections.
     *
     * @return executor for password reset requests
     */
    @Bean
    public ThreadPoolTaskExecutor passwordResetExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setThreadNamePrefix("password-reset-");
        executor.setCorePoolSize(2);
        executor.setMaxPoolSize(2);
        executor.setQueueCapacity(100);
        // Let emails that were already promised go out before shutting down.
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(20);
        return executor;
    }
}
