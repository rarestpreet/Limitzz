package com.project.limiter.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

import java.time.Duration;

@Data
@Configuration
@ConfigurationProperties(prefix = "limitzz.auth-rate-limit")
public class AuthRateLimiterProperties {

    private int maxFailedLoginsPerUser = 5;
    private int maxFailedLoginsPerIp = 20;
    private Duration loginWindow = Duration.ofMinutes(15);
    private Duration loginLockoutDuration = Duration.ofMinutes(15);

    private int maxOtpPerUser = 3;
    private Duration otpUserWindow = Duration.ofMinutes(15);
    private int maxOtpPerIp = 10;
    private Duration otpIpWindow = Duration.ofHours(1);
    /** Codes that may be tried per account in the window, from any IP. A new code does not reset the count. */
    private int maxOtpAttempts = 5;
    private Duration otpAttemptWindow = Duration.ofMinutes(15);

    private int maxAuthRequestsPerMinutePerIp = 30;
    private Duration floodWindow = Duration.ofMinutes(1);

    private Prefixes prefixes = new Prefixes();

    @Data
    public static class Prefixes {
        private String lockoutUser = "ratelimit:auth:login:lockout:user:";
        private String lockoutIp = "ratelimit:auth:login:lockout:ip:";
        private String failUser = "ratelimit:auth:login:fail:user:";
        private String failIp = "ratelimit:auth:login:fail:ip:";
        private String otpUser = "ratelimit:auth:otp:user:";
        private String otpIp = "ratelimit:auth:otp:ip:";
        private String otpAttempt = "ratelimit:auth:otp:attempt:";
        private String floodIp = "ratelimit:auth:flood:ip:";
    }
}
