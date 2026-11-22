package com.project.limiter.model.protection;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.EnumMap;
import java.util.Map;

/**
 * Per-tenant (customer) protection defaults, stored as JSONB on the customer.
 * signalModes apply to every policy of the tenant unless the policy sets its own mode.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class TenantProtection {

    @Builder.Default
    private Map<SignalName, SignalMode> signalModes = new EnumMap<>(SignalName.class);

    /**
     * Opt-in (I9): accept the client device fingerprint ("deviceFingerprint" in /v1/check, produced by the browser
     * collector). Off by default; enabling it means the tenant has a lawful basis / consent for collecting it.
     */
    private Boolean deviceSignals;
}
