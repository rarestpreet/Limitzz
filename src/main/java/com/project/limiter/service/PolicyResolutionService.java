package com.project.limiter.service;

import com.project.limiter.cache.PolicyCacheService;
import com.project.limiter.cache.TenantProtectionCacheService;
import com.project.limiter.config.RateLimiterLimitsProperties;
import com.project.limiter.dto.request.RateLimitCheckRequest;
import com.project.limiter.exception.AbuseDetectedException;
import com.project.limiter.exception.InvalidPolicyConfigurationException;
import com.project.limiter.exception.LimitReachedException;
import com.project.limiter.exception.ResourceNotFoundException;
import com.project.limiter.model.ApiKey;
import com.project.limiter.model.Policy;
import com.project.limiter.model.Project;
import com.project.limiter.model.decision.DecisionTrace;
import com.project.limiter.model.enums.ApiKeyScope;
import com.project.limiter.model.enums.PolicyStatus;
import com.project.limiter.model.enums.ProjectStatus;
import com.project.limiter.model.enums.ReasonCode;
import com.project.limiter.model.protection.PolicyTemplate;
import com.project.limiter.model.protection.TenantProtection;
import com.project.limiter.repository.PolicyRepository;
import com.project.limiter.repository.ProjectRepository;
import com.project.limiter.security.Actor;
import com.project.limiter.utils.LogThrottle;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Finds the policy for a /v1/check, and creates it when the caller asked for createIfNotExist (roadmap 4.3).
 *
 * Project: projectId, else projectName (looked up; created only with createIfNotExist), else the account-wide
 * lookup (and the account's "Default" project for a new policy). An existing policy always wins and is never
 * changed by a template; a policy that exists but is inactive or terminated is never recreated.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class PolicyResolutionService {

    /** "No such policy" answers are remembered briefly so a flood of checks for a missing endpoint skips the database. */
    private static final long NEGATIVE_TTL_MS = 5_000L;
    private static final long PROJECT_NAME_TTL_MS = 60_000L;
    private static final int MAX_CACHE_ENTRIES = 50_000;

    public record Resolution(Policy policy, boolean created, boolean templateIgnored) {
    }

    private record Expiring<T>(T value, long expiresAtMs) {
    }

    private final PolicyCacheService policyCacheService;
    private final PolicyRepository policyRepository;
    private final ProjectRepository projectRepository;
    private final ProjectProvisioner projectProvisioner;
    private final TenantProtectionCacheService tenantProtectionCacheService;
    private final PolicyTemplateSupport policyTemplateSupport;
    private final ResourceLimitGuard resourceLimitGuard;
    private final AbuseCounterService abuseCounterService;
    private final RateLimiterLimitsProperties limitsProperties;
    private final PlatformTransactionManager transactionManager;

    private final Map<String, Long> missing = new ConcurrentHashMap<>();
    private final Map<String, Expiring<UUID>> projectsByName = new ConcurrentHashMap<>();

    public Resolution resolve(ApiKey apiKey, RateLimitCheckRequest request, DecisionTrace trace) {
        UUID customerId = apiKey.getCustomer().getId();
        String endpoint = request.getEndpoint();
        boolean create = Boolean.TRUE.equals(request.getCreateIfNotExist());
        UUID projectId = request.getProjectId();
        String projectName = request.getProjectName() != null && !request.getProjectName().isBlank()
                ? request.getProjectName().trim() : null;

        if (projectId == null && projectName != null) {
            projectId = projectIdByName(customerId, projectName);
            if (projectId == null) {
                if (!create) {
                    trace.add(ReasonCode.POLICY_NOT_FOUND);
                    throw new ResourceNotFoundException("No project named '" + projectName + "' in this account");
                }
                requireAutoCreate(apiKey, request, trace);
                projectId = provisionProject(apiKey, customerId, projectName, trace).getId();
            }
        }

        if (projectId != null) {
            Policy policy = findInProject(customerId, projectId, endpoint, create);
            if (policy != null) {
                return new Resolution(policy, false, drift(request, policy));
            }
            if (!create) {
                trace.add(ReasonCode.POLICY_NOT_FOUND);
                throw new ResourceNotFoundException(
                        "No active rate limit policy found for endpoint '" + endpoint + "' in project ID: " + projectId);
            }
            requireAutoCreate(apiKey, request, trace);
            Project project = projectRepository.findByIdAndCustomerId(projectId, customerId).orElse(null);
            if (project == null || project.getStatus() != ProjectStatus.ACTIVE) {
                trace.add(ReasonCode.POLICY_NOT_FOUND);
                throw new ResourceNotFoundException("Project " + projectId + " does not exist or is not active");
            }
            if (policyRepository.existsByProjectIdAndEndpoint(projectId, endpoint)) {
                // A deactivated or deleted policy is an operator decision: never recreate it
                trace.add(ReasonCode.POLICY_NOT_FOUND);
                throw new ResourceNotFoundException("The policy for endpoint '" + endpoint
                        + "' in this project is inactive; reactivate it instead of creating a new one");
            }
            return createPolicy(apiKey, project, request, trace);
        }

        // No project given: today's account-wide lookup
        Policy found = findAccountWide(customerId, endpoint, create, trace);
        if (found != null) {
            return new Resolution(found, false, drift(request, found));
        }
        if (!create) {
            trace.add(ReasonCode.POLICY_NOT_FOUND);
            throw new ResourceNotFoundException("No active rate limit policy configured for endpoint: " + endpoint);
        }
        requireAutoCreate(apiKey, request, trace);
        if (policyRepository.existsByProjectCustomerIdAndEndpoint(customerId, endpoint)) {
            trace.add(ReasonCode.POLICY_NOT_FOUND);
            throw new ResourceNotFoundException("A policy for endpoint '" + endpoint
                    + "' exists but is inactive; reactivate it instead of creating a new one");
        }
        Project project = provisionProject(apiKey, customerId, ProjectProvisioner.DEFAULT_PROJECT_NAME, trace);
        return createPolicy(apiKey, project, request, trace);
    }

    // ------------------------------------------------------------------------------------------------------

    private Policy findInProject(UUID customerId, UUID projectId, String endpoint, boolean bypassNegative) {
        Policy cached = policyCacheService.getByProjectAndEndpoint(projectId, endpoint).orElse(null);
        if (cached != null) {
            // The cache is keyed by project only: never hand another account's policy to this caller, and a
            // deactivated policy is not applied
            return customerId.equals(cached.getProject().getCustomer().getId()) && cached.getStatus() == PolicyStatus.ACTIVE
                    ? cached : null;
        }
        String negativeKey = customerId + "|" + projectId + "|" + endpoint;
        if (!bypassNegative && isMissing(negativeKey)) {
            return null;
        }
        Policy policy = policyRepository.findByProjectIdAndEndpointAndStatus(projectId, endpoint, PolicyStatus.ACTIVE).orElse(null);
        if (policy == null || !policy.getProject().getCustomer().getId().equals(customerId)) {
            remember(missing, negativeKey, System.currentTimeMillis() + NEGATIVE_TTL_MS);
            return null;
        }
        policyCacheService.put(policy);
        return policy;
    }

    private Policy findAccountWide(UUID customerId, String endpoint, boolean bypassNegative, DecisionTrace trace) {
        Policy cached = policyCacheService.getByEndpoint(customerId, endpoint).orElse(null);
        if (cached != null && cached.getStatus() == PolicyStatus.ACTIVE) {
            return cached;
        }
        String negativeKey = customerId + "|*|" + endpoint;
        if (!bypassNegative && isMissing(negativeKey)) {
            return null;
        }
        List<Policy> policies = policyRepository.findByProjectCustomerIdAndEndpointAndStatus(customerId, endpoint, PolicyStatus.ACTIVE);
        if (policies.isEmpty()) {
            remember(missing, negativeKey, System.currentTimeMillis() + NEGATIVE_TTL_MS);
            return null;
        }
        if (policies.size() > 1) {
            trace.add(ReasonCode.POLICY_AMBIGUOUS);
            throw new IllegalArgumentException("Multiple projects define endpoint '" + endpoint
                    + "'. Please specify 'projectId' or 'projectName' in request.");
        }
        policyCacheService.put(policies.get(0));
        return policies.get(0);
    }

    private UUID projectIdByName(UUID customerId, String name) {
        String key = customerId + "|" + name;
        Expiring<UUID> hit = projectsByName.get(key);
        long now = System.currentTimeMillis();
        if (hit != null && hit.expiresAtMs() > now) {
            return hit.value();
        }
        Project project = projectRepository.findByCustomerIdAndName(customerId, name)
                .filter(p -> p.getStatus() == ProjectStatus.ACTIVE)
                .orElse(null);
        if (project == null) {
            projectsByName.remove(key);
            return null;
        }
        remember(projectsByName, key, new Expiring<>(project.getId(), now + PROJECT_NAME_TTL_MS));
        return project.getId();
    }

    /** Key scope, account switch and endpoint hygiene; checked before anything is created. */
    private void requireAutoCreate(ApiKey apiKey, RateLimitCheckRequest request, DecisionTrace trace) {
        if (!apiKey.hasScope(ApiKeyScope.MANAGE)) {
            trace.add(ReasonCode.API_KEY_SCOPE);
            throw new AccessDeniedException("createIfNotExist needs an API key with the MANAGE scope");
        }
        TenantProtection settings = tenantProtectionCacheService.get(apiKey.getCustomer().getId()).orElse(null);
        if (settings == null || !Boolean.TRUE.equals(settings.getAutoCreatePolicies())) {
            trace.add(ReasonCode.INVALID_REQUEST);
            throw new IllegalArgumentException("createIfNotExist is switched off for this account: enable "
                    + "autoCreatePolicies in the protection settings (PUT /customers/me/protection)");
        }
        String endpoint = request.getEndpoint();
        if (endpoint.contains("?") || endpoint.contains("#")) {
            trace.add(ReasonCode.INVALID_REQUEST);
            throw new IllegalArgumentException("createIfNotExist needs a route template as endpoint (e.g. /orders/{id}), "
                    + "without a query string or fragment");
        }
    }

    private Project provisionProject(ApiKey apiKey, UUID customerId, String name, DecisionTrace trace) {
        try {
            ProjectProvisioner.Provisioned provisioned = projectProvisioner.ensure(customerId, name, Actor.autoCreate(apiKey.getPrefix()));
            remember(projectsByName, customerId + "|" + name,
                    new Expiring<>(provisioned.project().getId(), System.currentTimeMillis() + PROJECT_NAME_TTL_MS));
            return provisioned.project();
        } catch (LimitReachedException ex) {
            trace.add(ReasonCode.POLICY_LIMIT_REACHED);
            throw ex;
        }
    }

    private Resolution createPolicy(ApiKey apiKey, Project project, RateLimitCheckRequest request, DecisionTrace trace) {
        UUID customerId = apiKey.getCustomer().getId();
        PolicyTemplate template = request.getPolicy();
        String field = "policy";
        if (template == null) {
            TenantProtection settings = tenantProtectionCacheService.get(customerId).orElse(null);
            template = settings != null ? settings.getDefaultPolicyTemplate() : null;
            field = "defaultPolicyTemplate";
        }
        if (template == null) {
            template = PolicyTemplateSupport.serverDefault();
        }
        try {
            policyTemplateSupport.validate(template, field);
        } catch (InvalidPolicyConfigurationException ex) {
            trace.add(ReasonCode.INVALID_REQUEST);
            throw ex;
        }
        try {
            resourceLimitGuard.requirePolicyCapacity(customerId);
        } catch (LimitReachedException ex) {
            trace.add(ReasonCode.POLICY_LIMIT_REACHED);
            throw ex;
        }
        throttleCreation(customerId, trace);

        String endpoint = request.getEndpoint();
        String name = uniqueName(project.getId(), endpoint);
        final PolicyTemplate chosen = template;
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        try {
            Policy saved = tx.execute(status -> policyRepository.saveAndFlush(Policy.builder()
                    .project(project)
                    .name(name)
                    .endpoint(endpoint)
                    .algorithmType(chosen.getAlgorithmType())
                    .algorithmConfig(chosen.getAlgorithmConfig())
                    .keyStrategy(chosen.getKeyStrategy())
                    .failMode(chosen.getFailMode())
                    .status(PolicyStatus.ACTIVE)
                    .createdBy("key:" + apiKey.getPrefix())
                    .createdVia(com.project.limiter.model.enums.CreatedVia.AUTO)
                    .build()));
            policyCacheService.put(saved);
            forgetMissing(customerId, project.getId(), endpoint);
            trace.add(ReasonCode.POLICY_CREATED);
            log.info("Policy auto-created for endpoint '{}' in project {} by key {}", endpoint, project.getId(), apiKey.getPrefix());
            return new Resolution(saved, true, false);
        } catch (DataIntegrityViolationException race) {
            // Another caller created it a moment ago: use theirs
            Policy winner = policyRepository.findByProjectIdAndEndpointAndStatus(project.getId(), endpoint, PolicyStatus.ACTIVE)
                    .orElseThrow(() -> race);
            policyCacheService.put(winner);
            return new Resolution(winner, false, drift(request, winner));
        }
    }

    private void throttleCreation(UUID customerId, DecisionTrace trace) {
        int perMinute = limitsProperties.getResources().getMaxAutoCreatesPerMinute();
        List<AbuseCounterService.Count> counts = abuseCounterService.increment(List.of(
                new AbuseCounterService.Counter("autocreate:" + customerId, Duration.ofMinutes(1), perMinute)));
        if (!counts.isEmpty() && counts.get(0).exceeded()) {
            trace.add(ReasonCode.POLICY_CREATION_THROTTLED);
            long retryAfter = Math.max(1L, (long) Math.ceil(counts.get(0).windowRemainingMs() / 1000.0));
            if (LogThrottle.shouldLog("autocreate-throttle:" + customerId, 60_000L)) {
                log.warn("Policy auto-creation throttled for customer {} (more than {} per minute)", customerId, perMinute);
            }
            throw new AbuseDetectedException("Too many policies created automatically in the last minute (at most "
                    + perMinute + "). Send route templates such as /orders/{id} as endpoint, not raw paths.",
                    HttpStatus.TOO_MANY_REQUESTS, retryAfter, ReasonCode.POLICY_CREATION_THROTTLED.name());
        }
    }

    /** "auto: <endpoint>", made unique in the project (names include deleted policies). */
    private String uniqueName(UUID projectId, String endpoint) {
        String base = ("auto: " + endpoint);
        base = base.length() > 140 ? base.substring(0, 140) : base;
        String name = base;
        for (int i = 2; policyRepository.existsByProjectIdAndName(projectId, name) && i < 100; i++) {
            name = base + " (" + i + ")";
        }
        return name;
    }

    private boolean drift(RateLimitCheckRequest request, Policy policy) {
        return request.getPolicy() != null && Boolean.TRUE.equals(request.getCreateIfNotExist())
                && policyTemplateSupport.differs(request.getPolicy(), policy);
    }

    private boolean isMissing(String key) {
        Long until = missing.get(key);
        if (until == null) {
            return false;
        }
        if (until < System.currentTimeMillis()) {
            missing.remove(key, until);
            return false;
        }
        return true;
    }

    private void forgetMissing(UUID customerId, UUID projectId, String endpoint) {
        missing.remove(customerId + "|" + projectId + "|" + endpoint);
        missing.remove(customerId + "|*|" + endpoint);
    }

    private static <V> void remember(Map<String, V> map, String key, V value) {
        if (map.size() >= MAX_CACHE_ENTRIES) {
            map.clear();
        }
        map.put(key, value);
    }
}
