package com.project.limiter.service.impl;

import com.project.limiter.cache.TenantProtectionCacheService;
import com.project.limiter.config.ProtectionProperties;
import com.project.limiter.model.Policy;
import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;
import com.project.limiter.model.protection.TenantProtection;
import com.project.limiter.service.SignalModeResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class SignalModeResolverImpl implements SignalModeResolver {

    private final ProtectionProperties protectionProperties;
    private final TenantProtectionCacheService tenantProtectionCacheService;

    @Override
    public SignalMode resolve(SignalName signal, Policy policy, UUID customerId) {
        // Platform signals protect Limitzz itself: only the global setting applies
        if (signal.scope() == SignalName.Scope.PLATFORM) {
            SignalMode global = modeOf(protectionProperties.getSignalDefaults(), signal);
            return global != null ? global : SignalMode.OFF;
        }
        if (policy != null && policy.getProtection() != null) {
            SignalMode policyMode = modeOf(policy.getProtection().getSignalModes(), signal);
            if (policyMode != null) {
                return policyMode;
            }
        }
        Optional<TenantProtection> tenant = tenantProtectionCacheService.get(customerId);
        if (tenant.isPresent()) {
            SignalMode tenantMode = modeOf(tenant.get().getSignalModes(), signal);
            if (tenantMode != null) {
                return tenantMode;
            }
        }
        SignalMode global = modeOf(protectionProperties.getSignalDefaults(), signal);
        return global != null ? global : SignalMode.OFF;
    }

    private static SignalMode modeOf(Map<SignalName, SignalMode> modes, SignalName signal) {
        return modes != null ? modes.get(signal) : null;
    }
}
