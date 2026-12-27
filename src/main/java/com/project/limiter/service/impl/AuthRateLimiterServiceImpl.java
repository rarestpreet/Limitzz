package com.project.limiter.service.impl;

import com.project.limiter.algorithm.RedisScriptRunner;
import com.project.limiter.algorithm.ScriptCall;
import com.project.limiter.config.AuthRateLimiterProperties;
import com.project.limiter.dto.response.Decision;
import com.project.limiter.exception.RateLimitExceededException;
import com.project.limiter.model.enums.ServiceName;
import com.project.limiter.service.AuthRateLimiterService;
import com.project.limiter.service.ServiceHealthRegistry;
import com.project.limiter.utils.HashUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.concurrent.TimeUnit;

@Slf4j
@Service
@RequiredArgsConstructor
public class AuthRateLimiterServiceImpl implements AuthRateLimiterService {

    private final RedisTemplate<String, Object> redisTemplate;
    private final ServiceHealthRegistry serviceHealthRegistry;
    private final AuthRateLimiterProperties authProperties;
    private final RedisScriptRunner scriptRunner;
    private final RedisScript<List> windowCountScript;

    @Override
    public void checkLoginAllowed(String clientIp, String email) {
        if (!isRedisAvailable()) {
            return;
        }

        String safeIp = normalizeIp(clientIp);
        String safeEmail = normalizeEmail(email);

        // Check IP-wide lockout
        String ipLockoutKey = authProperties.getPrefixes().getLockoutIp() + safeIp;
        Long ipLockTtl = redisTemplate.getExpire(ipLockoutKey, TimeUnit.SECONDS);
        if (ipLockTtl != null && ipLockTtl > 0) {
            log.warn("Blocked login attempt: IP '{}' is locked out for {} more seconds", safeIp, ipLockTtl);
            throw new RateLimitExceededException(
                    "Too many failed login attempts from this network. Temporarily locked for security.",
                    Decision.builder().allowed(false).remaining(0L).cooldownPeriod(ipLockTtl * 1000L).build());
        }

        // Check user-composite lockout
        String userCompositeKey = buildUserCompositeKey(authProperties.getPrefixes().getLockoutUser(), safeIp, safeEmail);
        Long userLockTtl = redisTemplate.getExpire(userCompositeKey, TimeUnit.SECONDS);
        if (userLockTtl != null && userLockTtl > 0) {
            log.warn("Blocked login attempt: User '{}' from IP '{}' is locked out for {} more seconds",
                    safeEmail, safeIp, userLockTtl);
            throw new RateLimitExceededException(
                    "Too many failed login attempts for this account. Temporarily locked for 15 minutes.",
                    Decision.builder().allowed(false).remaining(0L).cooldownPeriod(userLockTtl * 1000L).build());
        }
    }

    @Override
    public void recordLoginFailure(String clientIp, String email) {
        if (!isRedisAvailable()) {
            return;
        }

        String safeIp = normalizeIp(clientIp);
        String safeEmail = normalizeEmail(email);

        // Record composite user failure
        String userFailKey = buildUserCompositeKey(authProperties.getPrefixes().getFailUser(), safeIp, safeEmail);
        Long userFailCount = redisTemplate.opsForValue().increment(userFailKey);
        if (userFailCount != null && userFailCount == 1L) {
            redisTemplate.expire(userFailKey, authProperties.getLoginWindow());
        }

        if (userFailCount != null && userFailCount >= authProperties.getMaxFailedLoginsPerUser()) {
            String userLockoutKey = buildUserCompositeKey(authProperties.getPrefixes().getLockoutUser(), safeIp, safeEmail);
            redisTemplate.opsForValue().set(userLockoutKey, "locked", authProperties.getLoginLockoutDuration());
            redisTemplate.delete(userFailKey);
            log.warn("Locked out account '{}' from IP '{}' for {} minutes after {} failed attempts",
                    safeEmail, safeIp, authProperties.getLoginLockoutDuration().toMinutes(), userFailCount);
        }

        // Record IP-wide failure
        String ipFailKey = authProperties.getPrefixes().getFailIp() + safeIp;
        Long ipFailCount = redisTemplate.opsForValue().increment(ipFailKey);
        if (ipFailCount != null && ipFailCount == 1L) {
            redisTemplate.expire(ipFailKey, authProperties.getLoginWindow());
        }

        if (ipFailCount != null && ipFailCount >= authProperties.getMaxFailedLoginsPerIp()) {
            String ipLockoutKey = authProperties.getPrefixes().getLockoutIp() + safeIp;
            redisTemplate.opsForValue().set(ipLockoutKey, "locked", authProperties.getLoginLockoutDuration());
            redisTemplate.delete(ipFailKey);
            log.warn("Locked out IP '{}' for {} minutes after {} failed attempts across accounts",
                    safeIp, authProperties.getLoginLockoutDuration().toMinutes(), ipFailCount);
        }
    }

    @Override
    public void recordLoginSuccess(String clientIp, String email) {
        if (!isRedisAvailable()) {
            return;
        }

        String safeIp = normalizeIp(clientIp);
        String safeEmail = normalizeEmail(email);

        String userFailKey = buildUserCompositeKey(authProperties.getPrefixes().getFailUser(), safeIp, safeEmail);
        redisTemplate.delete(userFailKey);
    }

    @Override
    public void checkAndRecordOtpRequest(String clientIp, String email) {
        if (!isRedisAvailable()) {
            return;
        }

        String safeIp = normalizeIp(clientIp);
        String safeEmail = normalizeEmail(email);

        // Check user OTP rate
        String userOtpKey = buildUserCompositeKey(authProperties.getPrefixes().getOtpUser(), safeIp, safeEmail);
        Long userOtpCount = redisTemplate.opsForValue().increment(userOtpKey);
        if (userOtpCount != null && userOtpCount == 1L) {
            redisTemplate.expire(userOtpKey, authProperties.getOtpUserWindow());
        }

        if (userOtpCount != null && userOtpCount > authProperties.getMaxOtpPerUser()) {
            Long ttl = redisTemplate.getExpire(userOtpKey, TimeUnit.SECONDS);
            long cooldown = (ttl != null && ttl > 0) ? ttl * 1000L : authProperties.getOtpUserWindow().toMillis();
            log.warn("Throttling OTP request for '{}' from IP '{}': exceeded max {} per 15 minutes",
                    safeEmail, safeIp, authProperties.getMaxOtpPerUser());
            throw new RateLimitExceededException(
                    "Too many OTP requests for this account. Please wait before requesting another OTP.",
                    Decision.builder().allowed(false).remaining(0L).cooldownPeriod(cooldown).build());
        }

        // Check IP OTP rate
        String ipOtpKey = authProperties.getPrefixes().getOtpIp() + safeIp;
        Long ipOtpCount = redisTemplate.opsForValue().increment(ipOtpKey);
        if (ipOtpCount != null && ipOtpCount == 1L) {
            redisTemplate.expire(ipOtpKey, authProperties.getOtpIpWindow());
        }

        if (ipOtpCount != null && ipOtpCount > authProperties.getMaxOtpPerIp()) {
            Long ttl = redisTemplate.getExpire(ipOtpKey, TimeUnit.SECONDS);
            long cooldown = (ttl != null && ttl > 0) ? ttl * 1000L : authProperties.getOtpIpWindow().toMillis();
            log.warn("Throttling OTP request from IP '{}': exceeded max {} per hour", safeIp, authProperties.getMaxOtpPerIp());
            throw new RateLimitExceededException(
                    "Too many OTP requests from your network. Please try again later.",
                    Decision.builder().allowed(false).remaining(0L).cooldownPeriod(cooldown).build());
        }
    }

    @Override
    public void recordOtpAttempt(String email) {
        // No Redis health check: the OTP itself lives in Redis, so an outage must fail the reset, not skip the limit
        List<?> reply = (List<?>) scriptRunner.execute(new ScriptCall(windowCountScript,
                List.of(otpAttemptKey(email)),
                List.of(String.valueOf(authProperties.getOtpAttemptWindow().toMillis()))));
        long attempts = ((Number) reply.get(0)).longValue();
        if (attempts > authProperties.getMaxOtpAttempts()) {
            long cooldownMs = Math.max(0L, ((Number) reply.get(1)).longValue());
            log.warn("Blocked password reset for '{}': more than {} OTP attempts", normalizeEmail(email),
                    authProperties.getMaxOtpAttempts());
            throw new RateLimitExceededException(
                    "Too many password reset attempts for this account. Please try again later.",
                    Decision.builder().allowed(false).remaining(0L).cooldownPeriod(cooldownMs).build());
        }
    }

    @Override
    public void clearOtpAttempts(String email) {
        redisTemplate.delete(otpAttemptKey(email));
    }

    private String otpAttemptKey(String email) {
        return authProperties.getPrefixes().getOtpAttempt() + HashUtil.hashSha256(normalizeEmail(email));
    }

    private boolean isRedisAvailable() {
        return serviceHealthRegistry.isServiceUp(ServiceName.REDIS);
    }

    private String buildUserCompositeKey(String prefix, String ip, String email) {
        String composite = ip + ":" + email.toLowerCase();
        return prefix + HashUtil.hashSha256(composite);
    }

    private String normalizeIp(String clientIp) {
        return (clientIp != null && !clientIp.isBlank()) ? clientIp.trim() : "unknown";
    }

    private String normalizeEmail(String email) {
        return (email != null && !email.isBlank()) ? email.trim().toLowerCase() : "anonymous";
    }
}
