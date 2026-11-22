package com.project.limiter.service.impl;

import com.project.limiter.cache.PolicyCacheService;
import com.project.limiter.config.AlgorithmConfig;
import com.project.limiter.config.AnchoredWindowConfig;
import com.project.limiter.config.TokenBucketConfig;
import com.project.limiter.dto.request.CreatePolicyRequest;
import com.project.limiter.dto.request.UpdatePolicyRequest;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.dto.response.PolicyResponse;
import com.project.limiter.exception.DuplicateResourceException;
import com.project.limiter.exception.InvalidPolicyConfigurationException;
import com.project.limiter.exception.ResourceNotFoundException;
import com.project.limiter.model.Policy;
import com.project.limiter.model.Project;
import com.project.limiter.model.enums.AlgorithmType;
import com.project.limiter.model.enums.PolicyStatus;
import com.project.limiter.repository.PolicyRepository;
import com.project.limiter.repository.ProjectRepository;
import com.project.limiter.service.PolicyService;
import com.project.limiter.specification.PolicySpecification;
import com.project.limiter.model.enums.SignalName;
import com.project.limiter.service.SensitiveRouteRegistry;
import com.project.limiter.utils.EntityMapper;
import com.project.limiter.security.Actor;
import com.project.limiter.service.ResourceLimitGuard;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class PolicyServiceImpl implements PolicyService {

    private final PolicyRepository policyRepository;
    private final ProjectRepository projectRepository;
    private final PolicyCacheService policyCacheService;
    private final ResourceLimitGuard resourceLimitGuard;
    private final SensitiveRouteRegistry sensitiveRouteRegistry;

    @Override
    @Transactional
    public PolicyResponse createPolicy(UUID customerId, UUID projectId, CreatePolicyRequest request) {
        log.info("Creating policy '{}' for projectId: {}, customerId: {}", request.getName(), projectId, customerId);

        // Verify project ownership
        Project project = projectRepository.findByIdAndCustomerId(projectId, customerId)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Project not found with ID: " + projectId));

        // Validate algorithmConfig matches algorithmType
        validateConfigMatchesType(request.getAlgorithmType(), request.getAlgorithmConfig());
        if (request.getProtection() != null) {
            SignalName.requireTenantScope(request.getProtection().getSignalModes());
        }

        // Uniqueness: name must not conflict within the same project
        if (policyRepository.existsByProjectIdAndName(projectId, request.getName())) {
            throw new DuplicateResourceException(
                    "A policy named '" + request.getName() + "' already exists in this project");
        }

        // Uniqueness: endpoint must not conflict within the same project
        if (policyRepository.existsByProjectIdAndEndpoint(projectId, request.getEndpoint())) {
            throw new DuplicateResourceException(
                    "A policy for endpoint '" + request.getEndpoint() + "' already exists in this project");
        }

        resourceLimitGuard.requirePolicyCapacity(customerId);
        Actor actor = Actor.current();
        Policy policy = Policy.builder()
                .project(project)
                .createdBy(actor.name())
                .createdVia(actor.via())
                .name(request.getName())
                .endpoint(request.getEndpoint())
                .algorithmType(request.getAlgorithmType())
                .algorithmConfig(request.getAlgorithmConfig())
                .keyStrategy(request.getKeyStrategy())
                .failMode(request.getFailMode())
                .status(PolicyStatus.ACTIVE)
                .protection(request.getProtection())
                .build();

        Policy saved = policyRepository.save(policy);
        policyCacheService.put(saved);
        log.info("Policy created with ID: {}", saved.getId());
        return toResponse(saved);
    }

    @Override
    @Transactional(readOnly = true)
    public PageResponse<PolicyResponse> getPolicies(UUID customerId, UUID projectId, PolicyStatus status, AlgorithmType algorithmType, String endpoint, Pageable pageable) {
        log.info("Fetching paged policies for customerId: {}, projectId: {} (page: {}, size: {}, sort: {})",
                customerId, projectId, pageable.getPageNumber(), pageable.getPageSize(), pageable.getSort());

        if (projectId != null) {
            projectRepository.findByIdAndCustomerId(projectId, customerId)
                    .orElseThrow(() -> new ResourceNotFoundException("Project not found with ID: " + projectId));
        }

        Specification<Policy> spec = PolicySpecification.build(customerId, projectId, status, algorithmType, endpoint);
        Page<PolicyResponse> page = policyRepository.findAll(spec, pageable)
                .map(this::toResponse);
        return PageResponse.from(page);
    }

    @Override
    @Transactional(readOnly = true)
    public PolicyResponse getPolicyById(UUID customerId, UUID policyId) {
        log.info("Fetching policyId: {} for customerId: {}", policyId, customerId);
        Policy policy = policyRepository.findByIdAndProjectCustomerId(policyId, customerId)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Policy not found with ID: " + policyId));
        return toResponse(policy);
    }

    @Override
    @Transactional
    public PolicyResponse updatePolicy(UUID customerId, UUID policyId, UpdatePolicyRequest request) {
        log.info("Updating policyId: {} for customerId: {}", policyId, customerId);

        Policy policy = policyRepository.findByIdAndProjectCustomerId(policyId, customerId)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Policy not found with ID: " + policyId));

        // Validate algorithmConfig matches algorithmType
        validateConfigMatchesType(request.getAlgorithmType(), request.getAlgorithmConfig());
        if (request.getProtection() != null) {
            SignalName.requireTenantScope(request.getProtection().getSignalModes());
        }

        UUID projectId = policy.getProject().getId();

        // Uniqueness: name must not conflict with another policy in the same project
        if (!policy.getName().equals(request.getName())
                && policyRepository.existsByProjectIdAndNameAndIdNot(projectId, request.getName(), policyId)) {
            throw new DuplicateResourceException(
                    "A policy named '" + request.getName() + "' already exists in this project");
        }

        // Uniqueness: endpoint must not conflict with another policy in the same project
        if (!policy.getEndpoint().equals(request.getEndpoint())
                && policyRepository.existsByProjectIdAndEndpointAndIdNot(projectId, request.getEndpoint(), policyId)) {
            throw new DuplicateResourceException(
                    "A policy for endpoint '" + request.getEndpoint() + "' already exists in this project");
        }

        policy.setName(request.getName());
        policy.setEndpoint(request.getEndpoint());
        policy.setAlgorithmType(request.getAlgorithmType());
        policy.setAlgorithmConfig(request.getAlgorithmConfig());
        policy.setKeyStrategy(request.getKeyStrategy());
        policy.setFailMode(request.getFailMode());
        policy.setStatus(request.getStatus());
        if (request.getProtection() != null) {
            policy.setProtection(request.getProtection());
        }
        policy.markUpdatedAt();

        policyCacheService.evict(policy);
        Policy saved = policyRepository.save(policy);
        policyCacheService.put(saved);
        return toResponse(saved);
    }

    @Override
    @Transactional
    public PolicyResponse updatePolicyStatus(UUID customerId, UUID policyId, PolicyStatus status) {
        log.info("Updating status of policyId: {} to {} for customerId: {}", policyId, status, customerId);

        Policy policy = policyRepository.findByIdAndProjectCustomerId(policyId, customerId)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Policy not found with ID: " + policyId));

        policyCacheService.evict(policy);
        policy.setStatus(status);
        policy.markUpdatedAt();
        Policy saved = policyRepository.save(policy);
        if (saved.getStatus() == PolicyStatus.ACTIVE) {
            policyCacheService.put(saved); // only active policies are served from the cache
        }
        return toResponse(saved);
    }

    @Override
    @Transactional
    public void deletePolicy(UUID customerId, UUID policyId) {
        log.info("Deleting policyId: {} for customerId: {}", policyId, customerId);

        Policy policy = policyRepository.findByIdAndProjectCustomerId(policyId, customerId)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Policy not found with ID: " + policyId));

        policyCacheService.evict(policy);
        policyRepository.delete(policy);
    }

    private void validateConfigMatchesType(AlgorithmType type, AlgorithmConfig config) {
        if (config == null) {
            throw new InvalidPolicyConfigurationException("algorithmConfig must not be null");
        }
        if (type == AlgorithmType.TOKEN_BUCKET && !(config instanceof TokenBucketConfig)) {
            throw new InvalidPolicyConfigurationException(
                    "algorithmType is TOKEN_BUCKET but algorithmConfig does not contain valid token bucket fields " +
                    "(capacity, refillRate, refillIntervalMs, ttlMs)");
        }
        if (type == AlgorithmType.ANCHORED_WINDOW && !(config instanceof AnchoredWindowConfig)) {
            throw new InvalidPolicyConfigurationException(
                    "algorithmType is ANCHORED_WINDOW but algorithmConfig does not contain valid anchored window fields " +
                    "(limit, windowMs)");
        }
    }

    private PolicyResponse toResponse(Policy policy) {
        PolicyResponse response = EntityMapper.toPolicyResponse(policy);
        response.setSensitiveCategory(sensitiveRouteRegistry.resolve(policy).orElse(null));
        return response;
    }
}
