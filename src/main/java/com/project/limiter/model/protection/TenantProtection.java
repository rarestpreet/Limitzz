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
}
