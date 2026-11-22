package com.project.limiter.service.impl;

import com.project.limiter.cache.TrafficOverrideCacheService;
import com.project.limiter.dto.request.CreateOverrideRequest;
import com.project.limiter.dto.response.OverrideResponse;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.exception.ResourceNotFoundException;
import com.project.limiter.model.ApiKey;
import com.project.limiter.model.TrafficOverride;
import com.project.limiter.model.enums.OverrideDimension;
import com.project.limiter.model.enums.OverrideType;
import com.project.limiter.repository.ApiKeyRepository;
import com.project.limiter.repository.TrafficOverrideRepository;
import com.project.limiter.service.TrafficOverrideService;
import com.project.limiter.utils.IpAddressMatcherUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class TrafficOverrideServiceImpl implements TrafficOverrideService {

    /** Bounds the per-request matching cost and memory per tenant. */
    static final int MAX_ACTIVE_PER_TENANT = 1000;

    private final TrafficOverrideRepository repository;
    private final TrafficOverrideCacheService cacheService;
    private final ApiKeyRepository apiKeyRepository;

    @Override
    @Transactional
    public OverrideResponse create(UUID customerId, String actor, CreateOverrideRequest request) {
        String value = request.getValue().trim();
        validateValue(customerId, request.getDimension(), value);
        if (request.getExpiresAt() != null && !request.getExpiresAt().isAfter(Instant.now())) {
            throw new IllegalArgumentException("expiresAt must be in the future");
        }
        Instant now = Instant.now();
        if (repository.findActive(customerId, now).size() >= MAX_ACTIVE_PER_TENANT) {
            throw new IllegalArgumentException("At most " + MAX_ACTIVE_PER_TENANT
                    + " active overrides are allowed; revoke or let some expire first");
        }

        TrafficOverride saved = repository.save(TrafficOverride.builder()
                .customerId(customerId)
                .type(request.getType())
                .dimension(request.getDimension())
                .value(value)
                .reason(request.getReason())
                .expiresAt(request.getExpiresAt())
                .createdBy(actor)
                .build());
        cacheService.evict(customerId);
        log.info("Override {} created by {}: {} {} '{}' (expires {}, reason: {})", saved.getId(), actor,
                saved.getType(), saved.getDimension(), saved.getValue(), saved.getExpiresAt(), saved.getReason());
        return toResponse(saved, now);
    }

    @Override
    @Transactional(readOnly = true)
    public PageResponse<OverrideResponse> list(UUID customerId, boolean includeInactive, Pageable pageable) {
        Instant now = Instant.now();
        Page<TrafficOverride> page = includeInactive
                ? repository.findByCustomerId(customerId, pageable)
                : repository.findActive(customerId, now, pageable);
        return PageResponse.from(page.map(o -> toResponse(o, now)));
    }

    @Override
    @Transactional
    public OverrideResponse revoke(UUID customerId, UUID overrideId, String actor) {
        TrafficOverride override = repository.findByIdAndCustomerId(overrideId, customerId)
                .orElseThrow(() -> new ResourceNotFoundException("Override not found with ID: " + overrideId));
        if (override.getRevokedAt() == null) {
            override.setRevokedAt(Instant.now());
            override.setRevokedBy(actor);
            override.markUpdatedAt();
            repository.save(override);
            cacheService.evict(customerId);
            log.info("Override {} revoked by {}: {} {} '{}'", override.getId(), actor, override.getType(),
                    override.getDimension(), override.getValue());
        }
        return toResponse(override, Instant.now());
    }

    @Override
    public Optional<TrafficOverride> match(UUID customerId, String clientIp, String userId, String apiKeyPrefix,
                                           String deviceFingerprint) {
        List<TrafficOverride> overrides = cacheService.getActive(customerId);
        if (overrides.isEmpty()) {
            return Optional.empty();
        }
        Instant now = Instant.now();
        TrafficOverride allow = null;
        for (TrafficOverride override : overrides) {
            if (!override.isActiveAt(now) || !matches(override, clientIp, userId, apiKeyPrefix, deviceFingerprint)) {
                continue;
            }
            if (override.getType() == OverrideType.DENY) {
                return Optional.of(override);
            }
            if (allow == null) {
                allow = override;
            }
        }
        return Optional.ofNullable(allow);
    }

    private static boolean matches(TrafficOverride override, String clientIp, String userId, String apiKeyPrefix,
                                   String deviceFingerprint) {
        return switch (override.getDimension()) {
            case IP -> clientIp != null && !clientIp.isBlank() && IpAddressMatcherUtil.matches(clientIp.trim(), override.getValue());
            case USER_ID -> userId != null && override.getValue().equals(userId.trim());
            case API_KEY -> apiKeyPrefix != null && override.getValue().equals(apiKeyPrefix);
            case DEVICE -> deviceFingerprint != null && override.getValue().equals(deviceFingerprint);
        };
    }

    private void validateValue(UUID customerId, OverrideDimension dimension, String value) {
        switch (dimension) {
            case IP -> {
                if (value.contains(",")) {
                    throw new IllegalArgumentException("An IP override takes one address or CIDR block; create one override per entry");
                }
                IpAddressMatcherUtil.validateAllowedIps(value);
            }
            case API_KEY -> {
                ApiKey key = apiKeyRepository.findByPrefix(value).orElse(null);
                if (key == null || !key.getCustomer().getId().equals(customerId)) {
                    throw new IllegalArgumentException("No API key with prefix '" + value + "' in this account");
                }
            }
            case USER_ID -> {
                // Any non-blank string: user ids are defined by the customer's application
            }
            case DEVICE -> {
                if (!value.matches("ds1\\.[0-9a-f]{64}")) {
                    throw new IllegalArgumentException("A DEVICE override takes a device fingerprint: ds1.<64 hex characters>");
                }
            }
        }
    }

    private static OverrideResponse toResponse(TrafficOverride o, Instant now) {
        return OverrideResponse.builder()
                .id(o.getId())
                .type(o.getType())
                .dimension(o.getDimension())
                .value(o.getValue())
                .reason(o.getReason())
                .expiresAt(o.getExpiresAt())
                .active(o.isActiveAt(now))
                .createdBy(o.getCreatedBy())
                .createdAt(o.getCreatedAt())
                .revokedAt(o.getRevokedAt())
                .revokedBy(o.getRevokedBy())
                .build();
    }
}
