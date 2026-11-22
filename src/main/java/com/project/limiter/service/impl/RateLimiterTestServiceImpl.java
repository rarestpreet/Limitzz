package com.project.limiter.service.impl;

import com.project.limiter.algorithm.Algorithm;
import com.project.limiter.algorithm.AnchoredWindowAlgorithm;
import com.project.limiter.algorithm.RedisScriptRunner;
import com.project.limiter.algorithm.ScriptCall;
import com.project.limiter.algorithm.TokenBucketAlgorithm;
import com.project.limiter.config.AlgorithmConfig;
import com.project.limiter.config.IdentityProperties;
import com.project.limiter.config.RateLimiterLimitsProperties;
import com.project.limiter.config.SystemDemoDataInitializer;
import com.project.limiter.dto.request.RateLimitTestRequest;
import com.project.limiter.dto.response.Decision;
import com.project.limiter.dto.response.GuestCheckResult;
import com.project.limiter.model.identity.GuestIdentity;
import com.project.limiter.dto.response.PolicyResponse;
import com.project.limiter.exception.QuotaExceededException;
import com.project.limiter.model.Policy;
import com.project.limiter.model.enums.AlgorithmType;
import com.project.limiter.model.enums.FailMode;
import com.project.limiter.model.enums.ServiceName;
import com.project.limiter.model.strategy.RateLimitContext;
import com.project.limiter.cache.PolicyCacheService;
import com.project.limiter.repository.PolicyRepository;
import com.project.limiter.service.RateLimiterTestService;
import com.project.limiter.service.ServiceHealthRegistry;
import com.project.limiter.utils.EntityMapper;
import com.project.limiter.utils.LogSanitizer;
import com.project.limiter.utils.LogThrottle;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Service;

import java.util.Collections;
import java.util.List;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class RateLimiterTestServiceImpl implements RateLimiterTestService {

    private final TokenBucketAlgorithm tokenBucketAlgorithm;
    private final AnchoredWindowAlgorithm anchoredWindowAlgorithm;
    private final ServiceHealthRegistry serviceHealthRegistry;
    private final PolicyRepository policyRepository;
    private final PolicyCacheService policyCacheService;
    private final RedisScriptRunner scriptRunner;
    private final RedisScript<Long> incrementScript;
    private final RateLimiterLimitsProperties limitsProperties;
    private final IdentityProperties identityProperties;

    private volatile List<PolicyResponse> cachedDemoPolicies = null;

    @Override
    public List<PolicyResponse> getDemoPolicies() {
        if (cachedDemoPolicies != null && !cachedDemoPolicies.isEmpty()) {
            return cachedDemoPolicies;
        }
        if (SystemDemoDataInitializer.DEMO_PROJECT_ID == null) {
            return Collections.emptyList();
        }
        List<PolicyResponse> policies = policyRepository.findByProjectId(SystemDemoDataInitializer.DEMO_PROJECT_ID)
                .stream()
                .map(EntityMapper::toPolicyResponse)
                .collect(Collectors.toList());
        cachedDemoPolicies = policies;
        return policies;
    }

    @Override
    public GuestCheckResult checkFreeRateLimit(RateLimitTestRequest request, String clientIp, GuestIdentity guest) {
        // 1. Guest budgets: per signed guest token and per device (IP range + request fingerprint).
        // Clearing cookies changes the token but not the device; changing networks changes the device but not the token.
        long guestLifetimeQuota = limitsProperties.getGuest().getLifetimeQuota();
        long deviceQuota = Math.max(1L, Math.round(guestLifetimeQuota * identityProperties.getGuestDeviceQuotaFactor()));
        String sanitizedIp = (clientIp != null && !clientIp.isBlank()) ? clientIp.trim() : "anonymous";
        String tokenQuotaKey = "quota:guest:token:" + guest.guestId();
        String deviceQuotaKey = "quota:guest:device:" + guest.deviceKey();

        // 2. Resolve DB Policy (using in-memory policy cache first, fallback to DB)
        Policy dbPolicy = null;
        if (request.getPolicyId() != null) {
            dbPolicy = policyCacheService.getById(request.getPolicyId()).orElse(null);
            if (dbPolicy == null) {
                dbPolicy = policyRepository.findById(request.getPolicyId()).orElse(null);
                if (dbPolicy != null) {
                    policyCacheService.put(dbPolicy);
                }
            }
        } else if (request.getEndpoint() != null && !request.getEndpoint().isBlank() && SystemDemoDataInitializer.DEMO_PROJECT_ID != null) {
            dbPolicy = policyCacheService.getByProjectAndEndpoint(SystemDemoDataInitializer.DEMO_PROJECT_ID, request.getEndpoint().trim()).orElse(null);
            if (dbPolicy == null) {
                dbPolicy = policyRepository.findByProjectIdAndEndpoint(SystemDemoDataInitializer.DEMO_PROJECT_ID, request.getEndpoint().trim()).orElse(null);
                if (dbPolicy != null) {
                    policyCacheService.put(dbPolicy);
                }
            }
        }

        if (dbPolicy == null && SystemDemoDataInitializer.DEMO_TOKEN_BUCKET_POLICY_ID != null) {
            dbPolicy = policyCacheService.getById(SystemDemoDataInitializer.DEMO_TOKEN_BUCKET_POLICY_ID).orElse(null);
            if (dbPolicy == null) {
                dbPolicy = policyRepository.findById(SystemDemoDataInitializer.DEMO_TOKEN_BUCKET_POLICY_ID).orElse(null);
                if (dbPolicy != null) {
                    policyCacheService.put(dbPolicy);
                }
            }
        }

        if (dbPolicy == null && SystemDemoDataInitializer.DEMO_PROJECT_ID != null) {
            dbPolicy = policyRepository.findByProjectId(SystemDemoDataInitializer.DEMO_PROJECT_ID)
                    .stream().findFirst().orElse(null);
            if (dbPolicy != null) {
                policyCacheService.put(dbPolicy);
            }
        }

        if (dbPolicy == null) {
            throw new IllegalStateException("System default demo policy not found in database");
        }

        FailMode failMode = dbPolicy.getFailMode() != null
                ? dbPolicy.getFailMode()
                : (request.getFailMode() != null ? request.getFailMode() : FailMode.FAIL_CLOSED);

        // Fast-fail health check before calling Redis
        if (!serviceHealthRegistry.isServiceUp(ServiceName.REDIS)) {
            log.warn("Redis is DOWN in ServiceHealthRegistry. Applying fail-safe mode: {}", failMode);
            return new GuestCheckResult(executeFailSafe(failMode), null);
        }

        AlgorithmType type = dbPolicy.getAlgorithmType();
        AlgorithmConfig config = dbPolicy.getAlgorithmConfig();

        RateLimitContext ctx = RateLimitContext.builder()
                .clientIp(sanitizedIp)
                .userId(request.getUserId())
                .endpoint(dbPolicy.getEndpoint())
                .customHeaders(request.getCustomHeaders() != null ? request.getCustomHeaders() : Collections.emptyMap())
                .build();

        String resolvedKey = (request.getBucketKey() != null && !request.getBucketKey().isBlank())
                ? request.getBucketKey().trim()
                : (dbPolicy.getKeyStrategy() != null ? dbPolicy.getKeyStrategy().resolveKey(ctx) : "guest:" + sanitizedIp);

        String isolatedBucketKey = "test:demo:" + dbPolicy.getId() + ":" + resolvedKey;

        // One Redis round-trip: guest quota counter and the demo policy's algorithm
        ScriptCall algorithmCall = (type == AlgorithmType.TOKEN_BUCKET)
                ? tokenBucketAlgorithm.prepare(isolatedBucketKey, config)
                : anchoredWindowAlgorithm.prepare(isolatedBucketKey, config);
        List<Object> results;
        try {
            results = scriptRunner.executeAll(List.of(
                    new ScriptCall(incrementScript, List.of(tokenQuotaKey), List.of()),
                    new ScriptCall(incrementScript, List.of(deviceQuotaKey), List.of()),
                    algorithmCall));
        } catch (Exception ex) {
            log.error("Redis failure during free rate limit check. Marking REDIS down: {}", ex.getMessage());
            serviceHealthRegistry.recordFailure(ServiceName.REDIS, ex.getMessage());
            return new GuestCheckResult(executeFailSafe(failMode), null);
        }

        long tokenCount = ((Number) results.get(0)).longValue();
        long deviceCount = ((Number) results.get(1)).longValue();
        long remaining = Math.max(0L, Math.min(guestLifetimeQuota - tokenCount, deviceQuota - deviceCount));
        if (tokenCount > guestLifetimeQuota || deviceCount > deviceQuota) {
            if (LogThrottle.shouldLog("guest-quota:" + guest.deviceKey(), 60_000L)) {
                log.warn("Guest demo quota exceeded (guest {}, device {}): guest count {}/{}, device count {}/{}",
                        LogSanitizer.pseudonymize(guest.guestId()), guest.deviceKey(), tokenCount, guestLifetimeQuota,
                        deviceCount, deviceQuota);
            }
            throw new QuotaExceededException("This device has used its " + guestLifetimeQuota + " free demo checks. Create a free account to keep testing.");
        }

        return new GuestCheckResult(Algorithm.decode(results.get(2), type.name()), remaining);
    }

    private Decision executeFailSafe(FailMode failMode) {
        if (failMode == FailMode.FAIL_OPEN) {
            return Decision.builder()
                    .allowed(true)
                    .remaining(1L)
                    .cooldownPeriod(0L)
                    .build();
        } else {
            return Decision.builder()
                    .allowed(false)
                    .remaining(0L)
                    .cooldownPeriod(10000L)
                    .build();
        }
    }
}
