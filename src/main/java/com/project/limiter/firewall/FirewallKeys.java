package com.project.limiter.firewall;

import java.util.UUID;

/** Redis key layout of the adaptive protection (all under fw:, per tenant where the data is tenant data). */
public final class FirewallKeys {

    private FirewallKeys() {
    }

    public static final String GLOBAL_BASELINE = "fw:bl:global";

    public static String tenantBaseline(UUID customerId) {
        return "fw:bl:tenant:" + customerId;
    }

    public static String routeBaseline(UUID policyId) {
        return "fw:bl:route:" + policyId;
    }

    public static String keyBaseline(String apiKeyPrefix) {
        return "fw:bl:key:" + apiKeyPrefix;
    }

    public static String ban(UUID customerId, Subject subject) {
        return "fw:ban:" + customerId + ":" + subject.id();
    }

    public static String strikes(UUID customerId, Subject subject) {
        return "fw:strike:" + customerId + ":" + subject.id();
    }

    public static String escalation(UUID customerId, Subject subject) {
        return "fw:banlvl:" + customerId + ":" + subject.id();
    }

    public static final String ZONE_PREFIX = "fw:rz:";

    public static String zone(UUID customerId, Subject subject) {
        return ZONE_PREFIX + customerId + ":" + subject.id();
    }

    public static String zoneIndex(UUID customerId) {
        return "fw:rzidx:" + customerId;
    }

    public static String stuffingCounters(UUID customerId, Subject subject) {
        return "fw:cs:" + customerId + ":" + subject.id();
    }

    public static String stuffingUsers(UUID customerId, Subject subject) {
        return "fw:csu:" + customerId + ":" + subject.id();
    }

    /** Authentication outcomes per targeted account (hashed user id). */
    public static String accountCounters(UUID customerId, String userHash) {
        return "fw:acct:" + customerId + ":" + userHash;
    }

    public static String accountIps(UUID customerId, String userHash) {
        return "fw:accti:" + customerId + ":" + userHash;
    }

    public static String enumerationState(UUID customerId, UUID policyId, Subject subject) {
        return "fw:en:" + customerId + ":" + policyId + ":" + subject.id();
    }

    public static String enumerationPaths(UUID customerId, UUID policyId, Subject subject) {
        return "fw:enp:" + customerId + ":" + policyId + ":" + subject.id();
    }

    public static String notFoundCounters(UUID customerId, UUID policyId, Subject subject) {
        return "fw:nf:" + customerId + ":" + policyId + ":" + subject.id();
    }
}
