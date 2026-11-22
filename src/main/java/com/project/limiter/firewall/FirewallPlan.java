package com.project.limiter.firewall;

import com.project.limiter.algorithm.ScriptCall;
import com.project.limiter.model.Policy;
import com.project.limiter.model.enums.SensitiveRouteCategory;
import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;
import lombok.Builder;
import lombok.Getter;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * What the adaptive protection does for one /v1/check: the signal modes in force, the caller's subjects, the
 * factor applied to the policy's limits, the script calls added to the request's Redis round-trip, and a
 * refusal when the caller is already known to be banned or blocked (then no Redis call is made at all).
 */
@Getter
@Builder
public class FirewallPlan {

    private final boolean active;
    private final UUID customerId;
    private final Policy policy;
    private final SensitiveRouteCategory category;
    private final Map<SignalName, SignalMode> modes;
    private final List<Subject> subjects;
    /** First subject (IP, else user id, else device): what enumeration is counted per. */
    private final Subject primary;
    private final List<String> baselineKeys;
    private final ScriptCall firewallCall;
    private final ScriptCall enumerationCall;
    private final double limitFactor;
    private final Refusal refusal;
    private final String userId;
    private final String path;

    public static FirewallPlan inactive() {
        return FirewallPlan.builder()
                .active(false)
                .modes(Collections.emptyMap())
                .subjects(Collections.emptyList())
                .baselineKeys(Collections.emptyList())
                .limitFactor(1.0)
                .build();
    }

    public SignalMode mode(SignalName signal) {
        SignalMode mode = modes.get(signal);
        return mode != null ? mode : SignalMode.OFF;
    }

    public boolean isOn(SignalName signal) {
        return mode(signal) != SignalMode.OFF;
    }
}
