package com.project.limiter.service.impl;

import com.project.limiter.config.ProtectionProperties;
import com.project.limiter.model.Policy;
import com.project.limiter.model.enums.SensitiveRouteCategory;
import com.project.limiter.model.protection.GuardLimit;
import com.project.limiter.model.protection.PolicyProtection;
import com.project.limiter.service.SensitiveRouteRegistry;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

@Service
public class SensitiveRouteRegistryImpl implements SensitiveRouteRegistry {

    private static final int CLASSIFICATION_CACHE_LIMIT = 10_000;

    private record CompiledRule(SensitiveRouteCategory category, List<Pattern> patterns, GuardLimit guard) {
    }

    private final List<CompiledRule> rules;
    private final List<Entry> entries;
    // Endpoints are a small, policy-defined set; cache classification so the hot path never runs regexes twice
    private final ConcurrentHashMap<String, Optional<SensitiveRouteCategory>> classified = new ConcurrentHashMap<>();

    public SensitiveRouteRegistryImpl(ProtectionProperties properties) {
        List<CompiledRule> compiled = new ArrayList<>();
        List<Entry> listed = new ArrayList<>();
        // Enum order defines precedence when an endpoint matches several categories
        for (SensitiveRouteCategory category : SensitiveRouteCategory.values()) {
            ProtectionProperties.SensitiveRouteRule rule = properties.getSensitiveRoutes().get(category);
            if (category == SensitiveRouteCategory.NONE || rule == null) {
                continue;
            }
            if (rule.getLimit() <= 0 || rule.getWindowMs() <= 0) {
                throw new IllegalStateException("Sensitive route category " + category + " needs a positive limit and window-ms");
            }
            List<Pattern> patterns = rule.getPatterns().stream().map(Pattern::compile).toList();
            compiled.add(new CompiledRule(category, patterns, new GuardLimit(rule.getLimit(), rule.getWindowMs())));
            listed.add(new Entry(category, List.copyOf(rule.getPatterns()), rule.getLimit(), rule.getWindowMs()));
        }
        this.rules = List.copyOf(compiled);
        this.entries = Collections.unmodifiableList(listed);
    }

    @Override
    public Optional<SensitiveRouteCategory> classify(String endpoint) {
        if (endpoint == null || endpoint.isBlank()) {
            return Optional.empty();
        }
        Optional<SensitiveRouteCategory> cached = classified.get(endpoint);
        if (cached != null) {
            return cached;
        }
        Optional<SensitiveRouteCategory> result = match(normalize(endpoint));
        if (classified.size() >= CLASSIFICATION_CACHE_LIMIT) {
            classified.clear();
        }
        classified.put(endpoint, result);
        return result;
    }

    @Override
    public Optional<SensitiveRouteCategory> resolve(Policy policy) {
        if (policy == null) {
            return Optional.empty();
        }
        PolicyProtection protection = policy.getProtection();
        if (protection != null && protection.getSensitiveCategory() != null) {
            SensitiveRouteCategory explicit = protection.getSensitiveCategory();
            return explicit == SensitiveRouteCategory.NONE ? Optional.empty() : Optional.of(explicit);
        }
        return classify(policy.getEndpoint());
    }

    @Override
    public GuardLimit guardFor(Policy policy, SensitiveRouteCategory category) {
        PolicyProtection protection = policy != null ? policy.getProtection() : null;
        if (protection != null && protection.getGuard() != null
                && protection.getGuard().getLimit() > 0 && protection.getGuard().getWindowMs() > 0) {
            return protection.getGuard();
        }
        return rules.stream()
                .filter(r -> r.category() == category)
                .findFirst()
                .map(CompiledRule::guard)
                .orElseThrow(() -> new IllegalStateException("No guard defaults configured for " + category));
    }

    @Override
    public List<Entry> entries() {
        return entries;
    }

    private Optional<SensitiveRouteCategory> match(String path) {
        for (CompiledRule rule : rules) {
            for (Pattern pattern : rule.patterns()) {
                if (pattern.matcher(path).find()) {
                    return Optional.of(rule.category());
                }
            }
        }
        return Optional.empty();
    }

    private static String normalize(String endpoint) {
        String path = endpoint.trim().toLowerCase(Locale.ROOT);
        int query = path.indexOf('?');
        if (query >= 0) {
            path = path.substring(0, query);
        }
        while (path.length() > 1 && path.endsWith("/")) {
            path = path.substring(0, path.length() - 1);
        }
        return path;
    }
}
