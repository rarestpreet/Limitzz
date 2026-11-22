package com.project.limiter.service;

import com.project.limiter.dto.request.CreateOverrideRequest;
import com.project.limiter.dto.response.OverrideResponse;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.model.TrafficOverride;
import org.springframework.data.domain.Pageable;

import java.util.Optional;
import java.util.UUID;

/**
 * Operator overrides (I4): allow / deny rules per tenant, with optional expiry, applied before any detector.
 * Changes are audited (who created / revoked, when) and take effect without a deploy.
 */
public interface TrafficOverrideService {

    OverrideResponse create(UUID customerId, String actor, CreateOverrideRequest request);

    PageResponse<OverrideResponse> list(UUID customerId, boolean includeInactive, Pageable pageable);

    OverrideResponse revoke(UUID customerId, UUID overrideId, String actor);

    /**
     * The override that applies to a check, if any. DENY wins over ALLOW when both match.
     *
     * @param clientIp     end user's IP from the check body (may be null)
     * @param userId       end user's id from the check body (may be null)
     * @param apiKeyPrefix prefix of the API key used
     * @param deviceFingerprint client device fingerprint, null unless the account opted in to device signals
     */
    Optional<TrafficOverride> match(UUID customerId, String clientIp, String userId, String apiKeyPrefix, String deviceFingerprint);
}
