package com.project.limiter.dto.response;

import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;
import com.project.limiter.service.SensitiveRouteRegistry;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.util.List;
import java.util.Map;

/**
 * Tenant protection settings: the tenant's own signal modes, the global defaults that apply where the
 * tenant sets none, the effective mode per signal, and the built-in sensitive route registry.
 */
@Getter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ProtectionSettingsResponse {
    private Map<SignalName, SignalMode> signalModes;
    private Map<SignalName, SignalMode> globalDefaults;
    private Map<SignalName, SignalMode> effectiveModes;
    private List<SensitiveRouteRegistry.Entry> sensitiveRoutes;
    /** Whether /v1/check accepts client device fingerprints for this account (I9 opt-in). */
    private boolean deviceSignals;
    /** Whether /v1/check may create missing policies (createIfNotExist). */
    private boolean autoCreatePolicies;
    /** The account's template for auto-created policies, or null for the server default. */
    private com.project.limiter.model.protection.PolicyTemplate defaultPolicyTemplate;
    /** The template used when neither the check nor the account provides one. */
    private com.project.limiter.model.protection.PolicyTemplate serverDefaultPolicyTemplate;
}
