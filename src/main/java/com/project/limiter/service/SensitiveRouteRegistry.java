package com.project.limiter.service;

import com.project.limiter.model.Policy;
import com.project.limiter.model.enums.SensitiveRouteCategory;
import com.project.limiter.model.protection.GuardLimit;

import java.util.List;
import java.util.Optional;

/**
 * Built-in registry of sensitive route kinds (login, OTP, signup, password reset, search, checkout)
 * and the stricter default guard allowance for each.
 */
public interface SensitiveRouteRegistry {

    /** Category detected from the endpoint path alone, if any. */
    Optional<SensitiveRouteCategory> classify(String endpoint);

    /**
     * Effective category of a policy: its explicit setting wins (NONE opts out), otherwise detection
     * from its endpoint.
     */
    Optional<SensitiveRouteCategory> resolve(Policy policy);

    /** Guard allowance for the policy: its own override, else the category default. */
    GuardLimit guardFor(Policy policy, SensitiveRouteCategory category);

    /** Registry contents for display in the console and docs. */
    List<Entry> entries();

    record Entry(SensitiveRouteCategory category, List<String> patterns, long limit, long windowMs) {
    }
}
