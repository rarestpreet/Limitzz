package com.project.limiter.service;

import com.project.limiter.dto.request.RateLimitCheckRequest;
import com.project.limiter.firewall.FirewallPlan;
import com.project.limiter.firewall.Refusal;
import com.project.limiter.model.ApiKey;
import com.project.limiter.model.Policy;
import com.project.limiter.model.decision.DecisionTrace;

import java.util.Optional;

/**
 * Adaptive protection on /v1/check (A1-A3, A6, A7): learned baselines and anomaly flags, auto-tightening,
 * temporary bans, enumeration signals and red zones. Its Redis work rides in the same round-trip as the rate
 * limit; extra round-trips happen only for refused requests (strikes) and new findings.
 */
public interface AdaptiveProtectionService {

    /** Decides modes, tightening and script calls before the Redis round-trip; may refuse from local state. */
    FirewallPlan plan(ApiKey apiKey, Policy policy, RateLimitCheckRequest request, String deviceFingerprint, DecisionTrace trace);

    /** Applies the replies of the plan's script calls; returns a refusal when one is enforced. */
    Optional<Refusal> evaluate(FirewallPlan plan, Object firewallReply, Object enumerationReply, DecisionTrace trace);

    /** After the decision: counts refusals toward bans and remembers allowed decisions for /v1/feedback. */
    void afterDecision(FirewallPlan plan, boolean refusedByLimit, boolean allowed, String decisionId);

    /** True when the tenant's own traffic is currently anomalous (input to load shedding). */
    boolean isTenantAnomalous(java.util.UUID customerId);
}
