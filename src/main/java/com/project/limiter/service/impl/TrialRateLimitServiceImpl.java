package com.project.limiter.service.impl;

import com.project.limiter.algorithm.AnchoredWindowAlgorithm;
import com.project.limiter.algorithm.TokenBucketAlgorithm;
import com.project.limiter.config.AlgorithmConfig;
import com.project.limiter.config.AnchoredWindowConfig;
import com.project.limiter.config.SystemDemoDataInitializer;
import com.project.limiter.config.TokenBucketConfig;
import com.project.limiter.dto.request.TrialCheckRequest;
import com.project.limiter.dto.response.Decision;
import com.project.limiter.dto.response.RateLimitCheckResponse;
import com.project.limiter.dto.response.TrialRateLimitDecision;
import com.project.limiter.exception.BadCredentialsException;
import com.project.limiter.exception.RateLimitExceededException;
import com.project.limiter.model.ApiKey;
import com.project.limiter.model.Customer;
import com.project.limiter.model.Policy;
import com.project.limiter.model.decision.DecisionTrace;
import com.project.limiter.model.enums.AlgorithmType;
import com.project.limiter.model.enums.FailMode;
import com.project.limiter.model.enums.PolicyStatus;
import com.project.limiter.model.enums.ReasonCode;
import com.project.limiter.model.enums.ServiceName;
import com.project.limiter.model.strategy.RateLimitContext;
import com.project.limiter.repository.PolicyRepository;
import com.project.limiter.service.ApiKeyService;
import com.project.limiter.service.ServiceHealthRegistry;
import com.project.limiter.service.TrialRateLimitService;
import com.project.limiter.cache.PolicyCacheService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.Collections;
import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class TrialRateLimitServiceImpl implements TrialRateLimitService {

    private final ApiKeyService apiKeyService;
    private final TokenBucketAlgorithm tokenBucketAlgorithm;
    private final AnchoredWindowAlgorithm anchoredWindowAlgorithm;
    private final ServiceHealthRegistry serviceHealthRegistry;
    private final PolicyRepository policyRepository;
    private final PolicyCacheService policyCacheService;

    @Override
    public TrialRateLimitDecision checkTrialRateLimit(Customer authenticatedCustomer, String rawApiKey, TrialCheckRequest request,
                                                      DecisionTrace trace) {
        DecisionTrace decisionTrace = trace != null ? trace : new DecisionTrace();
        // 1. Authenticate customer via API Key or Bearer Session Token
        Customer customer = resolveCustomer(authenticatedCustomer, rawApiKey);

        // 2. Resolve DB Policy (user's policy first, fallback to pre-seeded demo policy)
        Policy dbPolicy = null;
        if (request.getPolicyId() != null) {
            dbPolicy = policyCacheService.getById(request.getPolicyId()).orElse(null);
            if (dbPolicy == null) {
                dbPolicy = policyRepository.findByIdAndProjectCustomerId(request.getPolicyId(), customer.getId()).orElse(null);
                if (dbPolicy == null) {
                    // Check if it's the pre-seeded demo policy ID
                    dbPolicy = policyRepository.findById(request.getPolicyId()).orElse(null);
                }
                if (dbPolicy != null) {
                    policyCacheService.put(dbPolicy);
                }
            }
        } else if (request.getEndpoint() != null && !request.getEndpoint().isBlank()) {
            dbPolicy = policyCacheService.getByEndpoint(customer.getId(), request.getEndpoint().trim()).orElse(null);
            if (dbPolicy == null) {
                List<Policy> userPolicies = policyRepository.findByProjectCustomerIdAndEndpointAndStatus(
                        customer.getId(), request.getEndpoint().trim(), PolicyStatus.ACTIVE);
                if (!userPolicies.isEmpty()) {
                    dbPolicy = userPolicies.get(0);
                    policyCacheService.put(dbPolicy);
                } else if (SystemDemoDataInitializer.DEMO_PROJECT_ID != null) {
                    // Fallback to pre-seeded demo policy matching endpoint
                    dbPolicy = policyRepository.findByProjectIdAndEndpoint(
                            SystemDemoDataInitializer.DEMO_PROJECT_ID, request.getEndpoint().trim()).orElse(null);
                    if (dbPolicy != null) {
                        policyCacheService.put(dbPolicy);
                    }
                }
            }
        }

        // If no policy found, fallback to system demo policy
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

        FailMode failMode = (dbPolicy.getFailMode() != null)
                ? dbPolicy.getFailMode()
                : (request.getFailMode() != null ? request.getFailMode() : FailMode.FAIL_CLOSED);

        AlgorithmType type = dbPolicy.getAlgorithmType();
        AlgorithmConfig config = dbPolicy.getAlgorithmConfig();

        // 3. Namespace bucketKey per Customer to guarantee multi-tenant trial isolation
        String sanitizedKey;
        if (request.getBucketKey() != null && !request.getBucketKey().isBlank()) {
            sanitizedKey = request.getBucketKey().trim().replaceAll("[^a-zA-Z0-9_.:-]", "");
        } else if (dbPolicy.getKeyStrategy() != null) {
            RateLimitContext ctx = RateLimitContext.builder()
                    .clientIp(request.getClientIp() != null ? request.getClientIp().trim() : "trial-ip")
                    .userId(request.getUserId())
                    .endpoint(dbPolicy.getEndpoint())
                    .apiKey(rawApiKey)
                    .customHeaders(request.getCustomHeaders() != null ? request.getCustomHeaders() : Collections.emptyMap())
                    .build();
            sanitizedKey = dbPolicy.getKeyStrategy().resolveKey(ctx);
        } else {
            sanitizedKey = "default";
        }

        if (sanitizedKey.isBlank()) {
            sanitizedKey = "default";
        }
        if (sanitizedKey.length() > 64) {
            sanitizedKey = sanitizedKey.substring(0, 64);
        }
        String isolatedBucketKey = "trial:" + customer.getId() + ":" + sanitizedKey;

        // 4. Resolve limits
        long configuredLimit;
        if (config instanceof TokenBucketConfig tb) {
            configuredLimit = tb.getCapacity();
        } else if (config instanceof AnchoredWindowConfig aw) {
            configuredLimit = aw.getLimit();
        } else {
            configuredLimit = 10L;
        }

        // Pre-check Redis Health before remote invocation
        if (!serviceHealthRegistry.isServiceUp(ServiceName.REDIS)) {
            log.warn("Redis is DOWN in ServiceHealthRegistry. Applying fail-safe mode {} for trial check", failMode);
            return handleTrialFailSafe(customer, failMode, configuredLimit, decisionTrace);
        }

        Decision decision;
        try {
            if (type == AlgorithmType.TOKEN_BUCKET) {
                decision = tokenBucketAlgorithm.resolveRequest(isolatedBucketKey, config);
            } else {
                decision = anchoredWindowAlgorithm.resolveRequest(isolatedBucketKey, config);
            }
        } catch (RateLimitExceededException ex) {
            decision = ex.getDecision();
            if (decision == null) {
                decision = Decision.builder().allowed(false).remaining(0L).cooldownPeriod(1000L).build();
            }
        } catch (Exception ex) {
            log.error("Redis failure during trial rate limit check. Marking REDIS down: {}", ex.getMessage());
            serviceHealthRegistry.recordFailure(ServiceName.REDIS, ex.getMessage());
            return handleTrialFailSafe(customer, failMode, configuredLimit, decisionTrace);
        }

        // 5. Build decision result
        boolean allowed = decision.isAllowed();
        long remaining = Math.max(0L, decision.getRemaining());
        long cooldownMs = Math.max(0L, decision.getCooldownPeriod());
        long resetSeconds = Math.max(1L, (long) Math.ceil(cooldownMs / 1000.0));
        Long retryAfterSeconds = allowed ? null : resetSeconds;
        if (!allowed) {
            decisionTrace.add(ReasonCode.RATE_LIMIT_EXCEEDED);
        }

        RateLimitCheckResponse responseBody = RateLimitCheckResponse.builder()
                .allowed(allowed)
                .remaining(remaining)
                .resetAfterMs(cooldownMs)
                .retryAfterMs(allowed ? null : cooldownMs)
                .reason(allowed ? null : "TRIAL_RATE_LIMIT_EXCEEDED")
                .decisionId(decisionTrace.getDecisionId())
                .reasons(decisionTrace.reasonNames())
                .build();

        return TrialRateLimitDecision.builder()
                .allowed(allowed)
                .limit(configuredLimit)
                .remaining(remaining)
                .resetSeconds(resetSeconds)
                .retryAfterSeconds(retryAfterSeconds)
                .customerId(customer.getId().toString())
                .responseBody(responseBody)
                .build();
    }

    private Customer resolveCustomer(Customer authenticatedCustomer, String rawApiKey) {
        if (authenticatedCustomer != null) {
            return authenticatedCustomer;
        }

        if (rawApiKey != null && !rawApiKey.isBlank()) {
            ApiKey apiKey = apiKeyService.validateApiKey(rawApiKey.trim());
            if (apiKey != null && apiKey.getCustomer() != null) {
                return apiKey.getCustomer();
            }
            throw new BadCredentialsException("Invalid, expired, or inactive API key provided for trial check");
        }

        throw new BadCredentialsException(
                "Trial check requires authentication: provide either an 'X-API-Key' header or 'Authorization: Bearer <session-token>'");
    }

    private TrialRateLimitDecision handleTrialFailSafe(Customer customer, FailMode failMode, long configuredLimit,
                                                       DecisionTrace trace) {
        boolean allowed = (failMode == FailMode.FAIL_OPEN);
        long remaining = allowed ? 1L : 0L;
        long resetSeconds = allowed ? 0L : 10L;
        Long retryAfterSeconds = allowed ? null : 10L;
        String reason = allowed ? "FAIL_OPEN_REDIS_UNAVAILABLE" : "REDIS_SERVICE_UNAVAILABLE_FAILSAFE";
        trace.add(allowed ? ReasonCode.SERVICE_DEGRADED_FAIL_OPEN : ReasonCode.SERVICE_UNAVAILABLE_FAIL_CLOSED);

        RateLimitCheckResponse responseBody = RateLimitCheckResponse.builder()
                .allowed(allowed)
                .remaining(remaining)
                .resetAfterMs(resetSeconds * 1000L)
                .retryAfterMs(allowed ? null : 10000L)
                .reason(reason)
                .decisionId(trace.getDecisionId())
                .reasons(trace.reasonNames())
                .build();

        return TrialRateLimitDecision.builder()
                .allowed(allowed)
                .limit(configuredLimit)
                .remaining(remaining)
                .resetSeconds(resetSeconds)
                .retryAfterSeconds(retryAfterSeconds)
                .customerId(customer.getId().toString())
                .responseBody(responseBody)
                .build();
    }
}
