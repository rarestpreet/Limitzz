package com.project.limiter.model.protection;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.project.limiter.model.enums.SensitiveRouteCategory;
import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;
import jakarta.validation.Valid;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.EnumMap;
import java.util.Map;

/**
 * Per-policy protection settings, stored as JSONB on the policy. Every field is optional.
 *
 * sensitiveCategory: null = detect from the endpoint path, NONE = never treat as sensitive, otherwise forced.
 * guard: overrides the category's default guard allowance.
 * signalModes: per-signal rollout mode for this policy; overrides the tenant and global defaults.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class PolicyProtection {

    private SensitiveRouteCategory sensitiveCategory;

    @Valid
    private GuardLimit guard;

    @Builder.Default
    private Map<SignalName, SignalMode> signalModes = new EnumMap<>(SignalName.class);
}
