package com.project.limiter.config;

import com.project.limiter.model.enums.SensitiveRouteCategory;
import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;
import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/**
 * Global protection defaults (limitzz.protection.*).
 *
 * signal-defaults: rollout mode per signal when neither the policy nor the tenant sets one.
 * sensitive-routes: built-in registry; each category has path patterns (regular expressions matched
 *   against the lower-cased endpoint) and the default guard allowance per caller.
 */
@Data
@Configuration
@ConfigurationProperties(prefix = "limitzz.protection")
public class ProtectionProperties {

    private Map<SignalName, SignalMode> signalDefaults = new EnumMap<>(SignalName.class);

    private Map<SensitiveRouteCategory, SensitiveRouteRule> sensitiveRoutes = new EnumMap<>(SensitiveRouteCategory.class);

    @Data
    public static class SensitiveRouteRule {
        private List<String> patterns = new ArrayList<>();
        private long limit;
        private long windowMs;
    }
}
