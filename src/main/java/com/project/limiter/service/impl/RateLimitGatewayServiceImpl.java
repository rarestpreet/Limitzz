package com.project.limiter.service.impl;

import com.project.limiter.algorithm.Algorithm;
import com.project.limiter.algorithm.AnchoredWindowAlgorithm;
import com.project.limiter.algorithm.RedisScriptRunner;
import com.project.limiter.algorithm.ScriptCall;
import com.project.limiter.algorithm.TokenBucketAlgorithm;
import com.project.limiter.cache.PolicyCacheService;
import com.project.limiter.cache.TenantProtectionCacheService;
import com.project.limiter.config.AlgorithmConfig;
import com.project.limiter.config.AnchoredWindowConfig;
import com.project.limiter.config.TokenBucketConfig;
import com.project.limiter.dto.request.RateLimitCheckRequest;
import com.project.limiter.dto.response.Decision;
import com.project.limiter.dto.response.RateLimitCheckResponse;
import com.project.limiter.dto.response.RateLimitGatewayDecision;
import com.project.limiter.firewall.FirewallPlan;
import com.project.limiter.firewall.Refusal;
import com.project.limiter.exception.BadCredentialsException;
import com.project.limiter.exception.QuotaExceededException;
import com.project.limiter.exception.ResourceNotFoundException;
import com.project.limiter.model.ApiKey;
import com.project.limiter.model.Policy;
import com.project.limiter.model.TrafficOverride;
import com.project.limiter.model.decision.DecisionTrace;
import com.project.limiter.model.enums.AlgorithmType;
import com.project.limiter.model.enums.FailMode;
import com.project.limiter.model.enums.OverrideType;
import com.project.limiter.model.enums.PolicyStatus;
import com.project.limiter.model.enums.ReasonCode;
import com.project.limiter.model.enums.SensitiveRouteCategory;
import com.project.limiter.model.enums.ServiceName;
import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;
import com.project.limiter.model.protection.GuardLimit;
import com.project.limiter.model.strategy.RateLimitContext;
import com.project.limiter.repository.PolicyRepository;
import com.project.limiter.service.AdaptiveProtectionService;
import com.project.limiter.service.ApiKeyService;
import com.project.limiter.service.LoadShedService;
import com.project.limiter.service.RateLimitGatewayService;
import com.project.limiter.service.SensitiveRouteRegistry;
import com.project.limiter.service.ServiceHealthRegistry;
import com.project.limiter.service.SignalModeResolver;
import com.project.limiter.service.TrafficOverrideService;
import com.project.limiter.utils.IpAddressMatcherUtil;
import com.project.limiter.utils.LogSanitizer;
import com.project.limiter.utils.LogThrottle;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;

@Slf4j
@Service
@RequiredArgsConstructor
public class RateLimitGatewayServiceImpl implements RateLimitGatewayService {

    private static final long REJECTION_LOG_INTERVAL_MS = 60_000L;
    private static final long OUTAGE_LOG_INTERVAL_MS = 10_000L;
    private static final long MAX_OVERRIDE_RETRY_AFTER_SECONDS = 3600L;

    private final ApiKeyService apiKeyService;
    private final PolicyRepository policyRepository;
    private final TokenBucketAlgorithm tokenBucketAlgorithm;
    private final AnchoredWindowAlgorithm anchoredWindowAlgorithm;
    private final RedisScriptRunner scriptRunner;
    private final ServiceHealthRegistry serviceHealthRegistry;
    private final PolicyCacheService policyCacheService;
    private final SensitiveRouteRegistry sensitiveRouteRegistry;
    private final SignalModeResolver signalModeResolver;
    private final TrafficOverrideService trafficOverrideService;
    private final TenantProtectionCacheService tenantProtectionCacheService;
    private final AdaptiveProtectionService adaptiveProtectionService;
    private final LoadShedService loadShedService;

    /** Sensitive-route guard planned for this request (null when the signal is off or the route is not sensitive). */
    private record GuardPlan(SensitiveRouteCategory category, SignalMode mode, GuardLimit limit, String bucketKey) {
    }

    /**
     * Not @Transactional: a transaction takes a database connection up front, so a PostgreSQL outage would stall
     * every check for the pool timeout and then fail it, although keys and policies are served from memory.
     * Cache misses read through the repositories, each in its own short read.
     */
    @Override
    public RateLimitGatewayDecision checkRateLimit(String rawApiKey, RateLimitCheckRequest request, String callerIp,
                                                   DecisionTrace trace) {
        DecisionTrace decisionTrace = trace != null ? trace : new DecisionTrace();

        // 1. Authenticate API key (no Redis access; quota is enforced in the pipeline below)
        if (rawApiKey == null || rawApiKey.isBlank()) {
            decisionTrace.add(ReasonCode.API_KEY_MISSING);
            throw new BadCredentialsException("Missing 'X-API-Key' header");
        }
        ApiKey apiKey = apiKeyService.authenticateApiKey(rawApiKey.trim());
        if (apiKey == null) {
            if (LogThrottle.shouldLog("invalid-key", OUTAGE_LOG_INTERVAL_MS)) {
                log.warn("Invalid, expired, or inactive API key provided for rate limit check (caller {}; further ones within 10s are not logged)", callerIp);
            }
            decisionTrace.add(ReasonCode.API_KEY_INVALID);
            throw new BadCredentialsException("Invalid, expired, or inactive API key");
        }

        // 1b. Enforce IP whitelist against the calling server's address only. The body clientIp identifies
        // the customer's end user and is caller-controlled, so it must never grant access to a stolen key.
        if (apiKey.getAllowedIps() != null && !apiKey.getAllowedIps().isBlank()) {
            if (callerIp == null || !IpAddressMatcherUtil.matches(callerIp, apiKey.getAllowedIps())) {
                if (LogThrottle.shouldLog("ip-denied:" + apiKey.getPrefix(), REJECTION_LOG_INTERVAL_MS)) {
                    log.warn("Access Denied: Calling IP '{}' is not authorized by API key '{}' IP whitelist ({})",
                            callerIp, apiKey.getPrefix(), apiKey.getAllowedIps());
                }
                decisionTrace.add(ReasonCode.CALLER_IP_NOT_ALLOWED);
                throw new AccessDeniedException(
                        "Calling IP " + (callerIp != null ? callerIp : "unknown") + " is not authorized for this API key");
            }
        }

        // 2. Resolve policy
        Policy policy = resolvePolicy(apiKey, request, decisionTrace);

        // 3. Extract target key via KeyStrategy
        RateLimitContext context = RateLimitContext.builder()
                .clientIp(request.getClientIp())
                .userId(request.getUserId())
                .endpoint(request.getEndpoint())
                .apiKey(rawApiKey)
                .customHeaders(request.getCustomHeaders() != null ? request.getCustomHeaders() : Collections.emptyMap())
                .build();

        String targetKey = policy.getKeyStrategy().resolveKey(context);
        String bucketKey = policy.getId() + ":" + targetKey;
        long limit = getLimit(policy);

        // 3b. Operator overrides come before any detector (I4): DENY refuses, ALLOW skips limits and detectors
        // Client device fingerprints are used only for accounts that opted in (I9)
        String deviceFingerprint = tenantProtectionCacheService.get(apiKey.getCustomer().getId())
                .filter(p -> Boolean.TRUE.equals(p.getDeviceSignals()))
                .map(p -> request.getDeviceFingerprint())
                .orElse(null);
        Optional<TrafficOverride> override = trafficOverrideService.match(
                apiKey.getCustomer().getId(), request.getClientIp(), request.getUserId(), apiKey.getPrefix(), deviceFingerprint);
        if (override.isPresent()) {
            return override.get().getType() == OverrideType.DENY
                    ? denyByOverride(override.get(), limit, decisionTrace)
                    : allowByOverride(apiKey, limit, decisionTrace);
        }

        // 3c. Global load shedding (A8): an overloaded platform answers like an unavailable store, following
        // the policy's fail mode, without touching Redis
        if (loadShedService.shouldShedTenant(apiKey.getCustomer().getId())
                && signalModeResolver.resolve(SignalName.LOAD_SHED, null, null) == SignalMode.ENFORCE) {
            return handleRedisFailure(policy, limit, decisionTrace, true);
        }

        // 3d. Adaptive protection (A1-A3, A6, A7): known bans and blocked zones refuse without Redis; anomalies
        // and elevated zones tighten the policy's limits. Any failure here degrades to plain rate limiting.
        FirewallPlan firewall;
        try {
            firewall = adaptiveProtectionService.plan(apiKey, policy, request, deviceFingerprint, decisionTrace);
        } catch (Exception ex) {
            if (LogThrottle.shouldLog("firewall-plan-error", OUTAGE_LOG_INTERVAL_MS)) {
                log.warn("Adaptive protection skipped for this check: {}", ex.toString());
            }
            firewall = FirewallPlan.inactive();
        }
        if (firewall.getRefusal() != null) {
            return refuse(firewall.getRefusal(), limit, decisionTrace);
        }
        long effectiveLimit = firewall.getLimitFactor() < 1.0 ? scaled(limit, firewall.getLimitFactor()) : limit;

        GuardPlan guard = planGuard(policy, apiKey, request, callerIp);

        // Check health registry before invoking Redis
        if (!serviceHealthRegistry.isServiceUp(ServiceName.REDIS)) {
            if (LogThrottle.shouldLog("redis-down", OUTAGE_LOG_INTERVAL_MS)) {
                log.warn("Redis is DOWN in ServiceHealthRegistry. Fast-failing with policy failMode: {}", policy.getFailMode());
            }
            return handleRedisFailure(policy, limit, decisionTrace, false);
        }

        // 4. One Redis round-trip: quota bookkeeping, the policy's algorithm and (if active) the sensitive-route guard
        List<ScriptCall> calls = new ArrayList<>(5);
        calls.add(apiKeyService.prepareQuotaCheck(apiKey));
        calls.add(prepareAlgorithm(policy, bucketKey, firewall.getLimitFactor()));
        if (guard != null) {
            calls.add(anchoredWindowAlgorithm.prepare(guard.bucketKey(), guard.limit().getLimit(), guard.limit().getWindowMs()));
        }
        int requiredCalls = calls.size();
        int firewallIndex = -1;
        int enumerationIndex = -1;
        if (firewall.getFirewallCall() != null) {
            firewallIndex = calls.size();
            calls.add(firewall.getFirewallCall());
        }
        if (firewall.getEnumerationCall() != null) {
            enumerationIndex = calls.size();
            calls.add(firewall.getEnumerationCall());
        }

        List<Object> results;
        Decision decision;
        Decision guardDecision = null;
        try {
            results = scriptRunner.executeAll(calls, requiredCalls);
            decision = Algorithm.decode(results.get(1), policy.getAlgorithmType().name());
            if (guard != null) {
                guardDecision = Algorithm.decode(results.get(2), "SensitiveRouteGuard");
            }
        } catch (Exception ex) {
            if (LogThrottle.shouldLog("redis-error", OUTAGE_LOG_INTERVAL_MS)) {
                log.error("Redis error while evaluating rate limit for bucketKey: {}. Marking REDIS down. Applying failMode: {}",
                        bucketKey, policy.getFailMode(), ex);
            }
            serviceHealthRegistry.recordFailure(ServiceName.REDIS, ex.getMessage());
            return handleRedisFailure(policy, limit, decisionTrace, false);
        }

        // 5. Plan quotas come first: an exhausted key is refused regardless of the rate limit
        try {
            apiKeyService.enforceQuota(apiKey, results.get(0));
        } catch (QuotaExceededException ex) {
            decisionTrace.add(ex.getReason());
            throw ex;
        }

        // 5b. Adaptive protection verdict (bans, CRITICAL zones, enumeration) from this round-trip
        Optional<Refusal> firewallRefusal = Optional.empty();
        try {
            firewallRefusal = adaptiveProtectionService.evaluate(firewall,
                    firewallIndex >= 0 ? results.get(firewallIndex) : null,
                    enumerationIndex >= 0 ? results.get(enumerationIndex) : null, decisionTrace);
        } catch (Exception ex) {
            if (LogThrottle.shouldLog("firewall-evaluate-error", OUTAGE_LOG_INTERVAL_MS)) {
                log.warn("Adaptive protection verdict skipped for this check: {}", ex.toString());
            }
        }
        if (firewallRefusal.isPresent()) {
            return refuse(firewallRefusal.get(), effectiveLimit, decisionTrace);
        }

        // 6. Combine the policy decision with the guard
        boolean allowed = decision.isAllowed();
        long reportedLimit = effectiveLimit;
        long remaining = Math.max(0L, decision.getRemaining());
        long cooldownMs = Math.max(0L, decision.getCooldownPeriod());
        if (!allowed) {
            decisionTrace.add(ReasonCode.RATE_LIMIT_EXCEEDED);
        }

        if (guardDecision != null && !guardDecision.isAllowed()) {
            long guardCooldownMs = Math.max(0L, guardDecision.getCooldownPeriod());
            if (guard.mode() == SignalMode.ENFORCE) {
                decisionTrace.add(ReasonCode.SENSITIVE_ROUTE_GUARD);
                if (allowed) {
                    // The guard is what refused the request, so report the guard's allowance
                    allowed = false;
                    reportedLimit = guard.limit().getLimit();
                    remaining = 0L;
                    cooldownMs = guardCooldownMs;
                } else {
                    cooldownMs = Math.max(cooldownMs, guardCooldownMs);
                }
                if (LogThrottle.shouldLog(guard.bucketKey(), guard.limit().getWindowMs())) {
                    log.warn("Sensitive route guard ({}) denied requests for policy {} (limit {} per {} ms, caller {})",
                            guard.category(), policy.getId(), guard.limit().getLimit(), guard.limit().getWindowMs(),
                            LogSanitizer.pseudonymize(guard.bucketKey()));
                }
            } else if (LogThrottle.shouldLog(guard.bucketKey(), guard.limit().getWindowMs())) {
                // SHADOW: record what would have happened, never change the response
                log.info("[shadow] Sensitive route guard ({}) would deny requests for policy {} (limit {} per {} ms, caller {}); decision {} unchanged",
                        guard.category(), policy.getId(), guard.limit().getLimit(), guard.limit().getWindowMs(),
                        LogSanitizer.pseudonymize(guard.bucketKey()), decisionTrace.getDecisionId());
            }
        }

        adaptiveProtectionService.afterDecision(firewall, !allowed, allowed, decisionTrace.getDecisionId());

        // 7. Build decision result
        long resetSeconds = Math.max(1L, (long) Math.ceil(cooldownMs / 1000.0));
        Long retryAfterSeconds = allowed ? null : resetSeconds;
        List<String> reasons = decisionTrace.reasonNames();

        RateLimitCheckResponse body = RateLimitCheckResponse.builder()
                .allowed(allowed)
                .remaining(remaining)
                .resetAfterMs(cooldownMs)
                .retryAfterMs(allowed ? null : cooldownMs)
                .reason(allowed || reasons.isEmpty() ? null : reasons.get(0))
                .decisionId(decisionTrace.getDecisionId())
                .reasons(reasons)
                .build();

        if (log.isDebugEnabled()) {
            log.debug("Decision {} on endpoint '{}' (user {}, client {}, project {}) -> allowed={}, remaining={}/{}, reasons={}",
                    decisionTrace.getDecisionId(), request.getEndpoint(), LogSanitizer.pseudonymize(request.getUserId()),
                    LogSanitizer.pseudonymize(request.getClientIp()), request.getProjectId(), allowed, remaining,
                    reportedLimit, reasons);
        }

        return RateLimitGatewayDecision.builder()
                .allowed(allowed)
                .limit(reportedLimit)
                .remaining(remaining)
                .resetSeconds(resetSeconds)
                .retryAfterSeconds(retryAfterSeconds)
                .degraded(false)
                .responseBody(body)
                .build();
    }

    /** A deny override refuses like a rate limit (429), retrying no earlier than the override's expiry (max 1 hour). */
    private RateLimitGatewayDecision denyByOverride(TrafficOverride override, long limit, DecisionTrace trace) {
        trace.add(ReasonCode.OVERRIDE_DENY);
        long retryAfterSeconds = MAX_OVERRIDE_RETRY_AFTER_SECONDS;
        if (override.getExpiresAt() != null) {
            long untilExpiry = Duration.between(Instant.now(), override.getExpiresAt()).getSeconds();
            retryAfterSeconds = Math.max(1L, Math.min(untilExpiry, MAX_OVERRIDE_RETRY_AFTER_SECONDS));
        }
        if (log.isDebugEnabled()) {
            log.debug("Decision {} refused by override {}", trace.getDecisionId(), override.getId());
        }
        return refusal(ReasonCode.OVERRIDE_DENY, retryAfterSeconds, limit, trace);
    }

    /** A refusal by the adaptive protection (ban, red zone, enumeration): 429 with the reason and Retry-After. */
    private RateLimitGatewayDecision refuse(Refusal refusal, long limit, DecisionTrace trace) {
        trace.add(refusal.reason());
        long retryAfterSeconds = Math.max(1L, (long) Math.ceil(refusal.retryAfterMs() / 1000.0));
        if (log.isDebugEnabled()) {
            log.debug("Decision {} refused by adaptive protection ({})", trace.getDecisionId(), refusal.reason());
        }
        return refusal(refusal.reason(), retryAfterSeconds, limit, trace);
    }

    private RateLimitGatewayDecision refusal(ReasonCode reason, long retryAfterSeconds, long limit, DecisionTrace trace) {
        return RateLimitGatewayDecision.builder()
                .allowed(false)
                .limit(limit)
                .remaining(0L)
                .resetSeconds(retryAfterSeconds)
                .retryAfterSeconds(retryAfterSeconds)
                .degraded(false)
                .responseBody(RateLimitCheckResponse.builder()
                        .allowed(false)
                        .remaining(0L)
                        .resetAfterMs(retryAfterSeconds * 1000L)
                        .retryAfterMs(retryAfterSeconds * 1000L)
                        .reason(reason.name())
                        .decisionId(trace.getDecisionId())
                        .reasons(trace.reasonNames())
                        .build())
                .build();
    }

    /**
     * An allow override skips the policy limit and every detector. Plan quotas still apply (they are billing,
     * not protection); if Redis is unavailable the request is simply allowed.
     */
    private RateLimitGatewayDecision allowByOverride(ApiKey apiKey, long limit, DecisionTrace trace) {
        trace.add(ReasonCode.OVERRIDE_ALLOW);
        if (serviceHealthRegistry.isServiceUp(ServiceName.REDIS)) {
            Object quotaResult = null;
            try {
                quotaResult = scriptRunner.execute(apiKeyService.prepareQuotaCheck(apiKey));
            } catch (Exception ex) {
                serviceHealthRegistry.recordFailure(ServiceName.REDIS, ex.getMessage());
            }
            if (quotaResult != null) {
                try {
                    apiKeyService.enforceQuota(apiKey, quotaResult);
                } catch (QuotaExceededException ex) {
                    trace.add(ex.getReason());
                    throw ex;
                }
            }
        }
        return RateLimitGatewayDecision.builder()
                .allowed(true)
                .limit(limit)
                .remaining(limit)
                .resetSeconds(0L)
                .retryAfterSeconds(null)
                .degraded(false)
                .responseBody(RateLimitCheckResponse.builder()
                        .allowed(true)
                        .remaining(limit)
                        .resetAfterMs(0L)
                        .retryAfterMs(null)
                        .reason(null)
                        .decisionId(trace.getDecisionId())
                        .reasons(trace.reasonNames())
                        .build())
                .build();
    }

    /**
     * The policy's algorithm call; factor below 1 tightens the allowance (same bucket, smaller capacity / limit,
     * so a tightened token bucket is clamped to the new capacity on its next refill).
     */
    private ScriptCall prepareAlgorithm(Policy policy, String bucketKey, double factor) {
        AlgorithmConfig config = policy.getAlgorithmConfig();
        if (factor < 1.0) {
            if (config instanceof TokenBucketConfig tb) {
                config = TokenBucketConfig.builder()
                        .capacity(scaled(tb.getCapacity(), factor))
                        .refillRate((int) scaled(tb.getRefillRate(), factor))
                        .refillIntervalMs(tb.getRefillIntervalMs())
                        .ttlMs(tb.getTtlMs())
                        .build();
            } else if (config instanceof AnchoredWindowConfig aw) {
                config = AnchoredWindowConfig.builder()
                        .limit(scaled(aw.getLimit(), factor))
                        .windowMs(aw.getWindowMs())
                        .build();
            }
        }
        if (policy.getAlgorithmType() == AlgorithmType.TOKEN_BUCKET) {
            return tokenBucketAlgorithm.prepare(bucketKey, config);
        }
        if (policy.getAlgorithmType() == AlgorithmType.ANCHORED_WINDOW) {
            return anchoredWindowAlgorithm.prepare(bucketKey, config);
        }
        throw new IllegalStateException("Unsupported algorithm type: " + policy.getAlgorithmType());
    }

    private static long scaled(long value, double factor) {
        return Math.max(1L, (long) Math.floor(value * factor));
    }

    /**
     * Plans the sensitive-route guard: only for sensitive routes and only when the signal is not OFF for
     * this policy / tenant. Counted per end user: the clientIp the customer sends, else the userId, else
     * the calling server's IP, shared across all of the tenant's routes of the same category.
     */
    private GuardPlan planGuard(Policy policy, ApiKey apiKey, RateLimitCheckRequest request, String callerIp) {
        Optional<SensitiveRouteCategory> category = sensitiveRouteRegistry.resolve(policy);
        if (category.isEmpty()) {
            return null;
        }
        SignalMode mode = signalModeResolver.resolve(SignalName.SENSITIVE_ROUTE_GUARD, policy, apiKey.getCustomer().getId());
        if (mode == SignalMode.OFF) {
            return null;
        }
        String identity;
        if (request.getClientIp() != null && !request.getClientIp().isBlank()) {
            identity = "ip:" + request.getClientIp().trim();
        } else if (request.getUserId() != null && !request.getUserId().isBlank()) {
            identity = "user:" + request.getUserId().trim();
        } else {
            identity = "caller:" + callerIp;
        }
        GuardLimit limit = sensitiveRouteRegistry.guardFor(policy, category.get());
        String bucketKey = "guard:" + apiKey.getCustomer().getId() + ":" + category.get() + ":" + identity;
        return new GuardPlan(category.get(), mode, limit, bucketKey);
    }

    private Policy resolvePolicy(ApiKey apiKey, RateLimitCheckRequest request, DecisionTrace trace) {
        if (request.getProjectId() != null) {
            Policy cached = policyCacheService.getByProjectAndEndpoint(request.getProjectId(), request.getEndpoint()).orElse(null);
            if (cached != null) {
                return cached;
            }

            Policy policy = policyRepository.findByProjectIdAndEndpointAndStatus(
                    request.getProjectId(), request.getEndpoint(), PolicyStatus.ACTIVE).orElse(null);

            if (policy == null || !policy.getProject().getCustomer().getId().equals(apiKey.getCustomer().getId())) {
                trace.add(ReasonCode.POLICY_NOT_FOUND);
                throw new ResourceNotFoundException(
                        "No active rate limit policy found for endpoint '" + request.getEndpoint() + "' in project ID: "
                                + request.getProjectId());
            }
            policyCacheService.put(policy);
            return policy;
        }

        Policy cached = policyCacheService.getByEndpoint(apiKey.getCustomer().getId(), request.getEndpoint()).orElse(null);
        if (cached != null) {
            return cached;
        }

        List<Policy> policies = policyRepository.findByProjectCustomerIdAndEndpointAndStatus(
                apiKey.getCustomer().getId(), request.getEndpoint(), PolicyStatus.ACTIVE);

        if (policies.isEmpty()) {
            trace.add(ReasonCode.POLICY_NOT_FOUND);
            throw new ResourceNotFoundException(
                    "No active rate limit policy configured for endpoint: " + request.getEndpoint());
        }

        if (policies.size() > 1) {
            trace.add(ReasonCode.POLICY_AMBIGUOUS);
            throw new IllegalArgumentException(
                    "Multiple projects define endpoint '" + request.getEndpoint()
                            + "'. Please specify 'projectId' in request.");
        }

        Policy resolved = policies.get(0);
        policyCacheService.put(resolved);
        return resolved;
    }

    private long getLimit(Policy policy) {
        if (policy.getAlgorithmConfig() instanceof TokenBucketConfig tb) {
            return tb.getCapacity();
        } else if (policy.getAlgorithmConfig() instanceof AnchoredWindowConfig aw) {
            return aw.getLimit();
        }
        return 0L;
    }

    /**
     * The store is unavailable (or the platform sheds load, A8): answer from the policy's fail mode. A shed
     * request carries LOAD_SHED instead of the outage reasons.
     */
    private RateLimitGatewayDecision handleRedisFailure(Policy policy, long limit, DecisionTrace trace, boolean shed) {
        if (policy.getFailMode() == FailMode.FAIL_OPEN) {
            ReasonCode openReason = shed ? ReasonCode.LOAD_SHED : ReasonCode.SERVICE_DEGRADED_FAIL_OPEN;
            trace.add(openReason);
            return RateLimitGatewayDecision.builder()
                    .allowed(true)
                    .limit(limit)
                    .remaining(1L)
                    .resetSeconds(0L)
                    .retryAfterSeconds(null)
                    .degraded(true)
                    .responseBody(RateLimitCheckResponse.builder()
                            .allowed(true)
                            .remaining(1L)
                            .resetAfterMs(0L)
                            .retryAfterMs(null)
                            .reason(openReason.name())
                            .decisionId(trace.getDecisionId())
                            .reasons(trace.reasonNames())
                            .build())
                    .build();
        }
        ReasonCode closedReason = shed ? ReasonCode.LOAD_SHED : ReasonCode.SERVICE_UNAVAILABLE_FAIL_CLOSED;
        trace.add(closedReason);
        return RateLimitGatewayDecision.builder()
                .allowed(false)
                .limit(limit)
                .remaining(0L)
                .resetSeconds(5L)
                .retryAfterSeconds(5L)
                .degraded(true)
                .responseBody(RateLimitCheckResponse.builder()
                        .allowed(false)
                        .remaining(0L)
                        .resetAfterMs(5000L)
                        .retryAfterMs(5000L)
                        .reason(closedReason.name())
                        .decisionId(trace.getDecisionId())
                        .reasons(trace.reasonNames())
                        .build())
                .build();
    }
}
