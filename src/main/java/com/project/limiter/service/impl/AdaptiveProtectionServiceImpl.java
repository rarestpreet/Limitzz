package com.project.limiter.service.impl;

import com.project.limiter.algorithm.ScriptCall;
import com.project.limiter.config.FirewallProperties;
import com.project.limiter.dto.request.RateLimitCheckRequest;
import com.project.limiter.firewall.DecisionContextStore;
import com.project.limiter.firewall.FirewallKeys;
import com.project.limiter.firewall.FirewallPlan;
import com.project.limiter.firewall.FirewallStateCache;
import com.project.limiter.firewall.Refusal;
import com.project.limiter.firewall.Subject;
import com.project.limiter.model.ApiKey;
import com.project.limiter.model.Policy;
import com.project.limiter.model.decision.DecisionTrace;
import com.project.limiter.model.enums.BanCause;
import com.project.limiter.model.enums.ReasonCode;
import com.project.limiter.model.enums.RedZoneDimension;
import com.project.limiter.model.enums.RedZoneLevel;
import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;
import com.project.limiter.service.AdaptiveProtectionService;
import com.project.limiter.service.RedZoneService;
import com.project.limiter.service.SensitiveRouteRegistry;
import com.project.limiter.service.SignalModeResolver;
import com.project.limiter.service.TemporaryBanService;
import com.project.limiter.utils.HashUtil;
import com.project.limiter.utils.LogSanitizer;
import com.project.limiter.utils.LogThrottle;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Slf4j
@Service
@RequiredArgsConstructor
public class AdaptiveProtectionServiceImpl implements AdaptiveProtectionService {

    private static final List<SignalName> TENANT_SIGNALS = List.of(SignalName.TRAFFIC_ANOMALY, SignalName.TEMPORARY_BAN,
            SignalName.CREDENTIAL_STUFFING, SignalName.ENUMERATION, SignalName.RED_ZONE);
    /** Last path segment that is a number (an ID being walked): /orders/1003, /users/42/profile -> 42 is not last. */
    private static final Pattern TRAILING_ID = Pattern.compile("/(\\d{1,18})/?$");
    private static final long LOG_INTERVAL_MS = 60_000L;
    private static final long FINDING_INTERVAL_MS = 10_000L;
    /** Retry-After for a CRITICAL red zone (the zone itself may last hours; clients should back off, not wait). */
    private static final long RED_ZONE_RETRY_MS = 60_000L;
    private static final int DETECTOR_POINTS = 10;
    private static final int WATCH_POINTS = 1;
    /** Index of the route baseline in the plan's baseline keys (global, tenant, route, key). */
    private static final int ROUTE_BASELINE = 2;

    private final SignalModeResolver signalModeResolver;
    private final SensitiveRouteRegistry sensitiveRouteRegistry;
    private final FirewallProperties firewallProperties;
    private final FirewallStateCache stateCache;
    private final DecisionContextStore contextStore;
    private final RedZoneService redZoneService;
    private final TemporaryBanService temporaryBanService;
    private final RedisScript<List> firewallCheckScript;
    private final RedisScript<List> enumerationScript;

    @Override
    public FirewallPlan plan(ApiKey apiKey, Policy policy, RateLimitCheckRequest request, String deviceFingerprint,
                             DecisionTrace trace) {
        UUID customerId = apiKey.getCustomer().getId();
        Map<SignalName, SignalMode> modes = new EnumMap<>(SignalName.class);
        boolean anyOn = false;
        for (SignalName signal : TENANT_SIGNALS) {
            SignalMode mode = signalModeResolver.resolve(signal, policy, customerId);
            modes.put(signal, mode);
            anyOn |= mode != SignalMode.OFF;
        }
        if (!anyOn) {
            return FirewallPlan.inactive();
        }

        List<Subject> subjects = new ArrayList<>(3);
        addIfPresent(subjects, Subject.of(RedZoneDimension.IP, request.getClientIp()));
        addIfPresent(subjects, Subject.of(RedZoneDimension.USER_ID, request.getUserId()));
        addIfPresent(subjects, Subject.of(RedZoneDimension.DEVICE, deviceFingerprint));
        Subject primary = subjects.isEmpty() ? null : subjects.get(0);

        boolean bansOn = on(modes, SignalName.TEMPORARY_BAN) || on(modes, SignalName.CREDENTIAL_STUFFING)
                || on(modes, SignalName.ENUMERATION);
        boolean zonesOn = on(modes, SignalName.RED_ZONE);
        long now = System.currentTimeMillis();

        FirewallPlan.FirewallPlanBuilder plan = FirewallPlan.builder()
                .active(true)
                .customerId(customerId)
                .policy(policy)
                .category(sensitiveRouteRegistry.resolve(policy).orElse(null))
                .modes(modes)
                .subjects(subjects)
                .primary(primary)
                .userId(request.getUserId())
                .path(request.getPath());

        // 1. Known bans and CRITICAL zones refuse without a Redis call
        Refusal refusal = localRefusal(customerId, subjects, modes, bansOn, zonesOn, now, trace);
        if (refusal != null) {
            return plan.refusal(refusal).baselineKeys(List.of()).limitFactor(1.0).build();
        }

        // 2. Tightening from state learned on earlier requests
        double factor = 1.0;
        List<String> baselineKeys = List.of();
        if (on(modes, SignalName.TRAFFIC_ANOMALY)) {
            baselineKeys = List.of(FirewallKeys.GLOBAL_BASELINE, FirewallKeys.tenantBaseline(customerId),
                    FirewallKeys.routeBaseline(policy.getId()), FirewallKeys.keyBaseline(apiKey.getPrefix()));
            // Only the route's own anomaly tightens (and is reported): a tenant- or key-wide spike usually comes
            // from one attacked route, and tightening every route would punish the tenant's legitimate traffic.
            // Tenant anomalies feed load shedding (A8); key anomalies are logged.
            String anomalous = stateCache.isAnomalous(baselineKeys.get(ROUTE_BASELINE), now) ? baselineKeys.get(ROUTE_BASELINE) : null;
            if (anomalous != null) {
                if (modes.get(SignalName.TRAFFIC_ANOMALY) == SignalMode.ENFORCE) {
                    factor *= firewallProperties.getBaseline().getTightenFactor();
                    trace.add(ReasonCode.TRAFFIC_ANOMALY);
                } else if (LogThrottle.shouldLog("shadow-tighten:" + anomalous, LOG_INTERVAL_MS)) {
                    log.info("[shadow] Traffic anomaly on {} would tighten limits x{} for policy {}; decision {} unchanged",
                            anomalous, firewallProperties.getBaseline().getTightenFactor(), policy.getId(), trace.getDecisionId());
                }
            }
        }
        if (zonesOn) {
            for (Subject subject : subjects) {
                FirewallStateCache.Zone zone = stateCache.zone(FirewallKeys.zone(customerId, subject), now);
                if (zone == null || zone.level() != RedZoneLevel.ELEVATED) {
                    continue;
                }
                if (zone.pinned() || modes.get(SignalName.RED_ZONE) == SignalMode.ENFORCE) {
                    factor *= firewallProperties.getRedZone().getThrottleFactor();
                    trace.add(ReasonCode.RED_ZONE);
                    break;
                } else if (LogThrottle.shouldLog("shadow-zone-throttle:" + customerId, LOG_INTERVAL_MS)) {
                    log.info("[shadow] Red zone ELEVATED on {} {} would throttle tenant {}; decision {} unchanged",
                            subject.dimension(), LogSanitizer.pseudonymize(subject.value()), customerId, trace.getDecisionId());
                }
            }
        }

        // 3. Script calls that ride in the rate-limit round-trip
        List<Subject> stateSubjects = (bansOn || zonesOn) ? subjects : List.of();
        ScriptCall firewallCall = null;
        if (!baselineKeys.isEmpty() || !stateSubjects.isEmpty()) {
            firewallCall = firewallCall(customerId, baselineKeys, stateSubjects);
        }
        ScriptCall enumerationCall = null;
        if (on(modes, SignalName.ENUMERATION) && primary != null && request.getPath() != null && !request.getPath().isBlank()) {
            enumerationCall = enumerationCall(customerId, policy.getId(), primary, request.getPath());
        }
        return plan.baselineKeys(baselineKeys)
                .subjects(subjects)
                .firewallCall(firewallCall)
                .enumerationCall(enumerationCall)
                .limitFactor(factor)
                .build();
    }

    @Override
    public Optional<Refusal> evaluate(FirewallPlan plan, Object firewallReply, Object enumerationReply, DecisionTrace trace) {
        if (!plan.isActive()) {
            return Optional.empty();
        }
        long now = System.currentTimeMillis();
        Refusal refusal = null;
        UUID customerId = plan.getCustomerId();

        if (firewallReply instanceof List<?> values) {
            int idx = 0;
            List<String> baselineKeys = plan.getBaselineKeys();
            for (int i = 0; i < baselineKeys.size(); i++) {
                long score = number(values.get(idx));
                boolean anomalous = number(values.get(idx + 1)) == 1L;
                idx += 3;
                String key = baselineKeys.get(i);
                if (i == 0) {
                    stateCache.setGlobalScore(score, now);
                    continue;
                }
                boolean wasAnomalous = stateCache.isAnomalous(key, now);
                stateCache.setAnomalous(key, anomalous, now + firewallProperties.getBaseline().getHold().toMillis());
                if (anomalous && !wasAnomalous) {
                    boolean enforce = plan.mode(SignalName.TRAFFIC_ANOMALY) == SignalMode.ENFORCE;
                    if (enforce && i == ROUTE_BASELINE) {
                        trace.add(ReasonCode.TRAFFIC_ANOMALY);
                    }
                    if (LogThrottle.shouldLog("anomaly:" + key, LOG_INTERVAL_MS)) {
                        log.warn("{}Traffic anomaly on {} (z = {}){}", enforce ? "" : "[shadow] ", key, score / 100.0,
                                i == ROUTE_BASELINE
                                        ? ": route limits " + (enforce ? "tightened" : "would be tightened") + " for "
                                                + firewallProperties.getBaseline().getHold().toSeconds() + " s"
                                        : "");
                    }
                }
            }
            List<Subject> stateSubjects = (values.size() - idx) / 4 == plan.getSubjects().size() ? plan.getSubjects() : List.of();
            int nd = stateSubjects.size();
            for (int i = 0; i < nd; i++) {
                long remaining = number(values.get(idx + i * 2));
                Subject subject = stateSubjects.get(i);
                String banKey = FirewallKeys.ban(customerId, subject);
                if (remaining <= 0) {
                    stateCache.removeBan(banKey);
                    continue;
                }
                BanCause cause = BanCause.ofCode(number(values.get(idx + i * 2 + 1)));
                stateCache.putBan(banKey, now + remaining, cause);
                if (plan.mode(cause.signal()) == SignalMode.ENFORCE) {
                    if (refusal == null) {
                        refusal = new Refusal(cause.reason(), remaining);
                    }
                } else if (LogThrottle.shouldLog("shadow-ban:" + banKey, LOG_INTERVAL_MS)) {
                    log.info("[shadow] Temporary ban ({}) on {} {} would refuse; decision {} unchanged", cause,
                            subject.dimension(), LogSanitizer.pseudonymize(subject.value()), trace.getDecisionId());
                }
            }
            idx += nd * 2;
            for (int i = 0; i < nd; i++) {
                RedZoneLevel level = RedZoneLevel.ofOrdinal(number(values.get(idx + i * 2)));
                boolean pinned = number(values.get(idx + i * 2 + 1)) == 1L;
                Subject subject = stateSubjects.get(i);
                stateCache.putZone(FirewallKeys.zone(customerId, subject), level, pinned, now);
                if (level != RedZoneLevel.CRITICAL || plan.mode(SignalName.RED_ZONE) == SignalMode.OFF) {
                    continue;
                }
                if (pinned || plan.mode(SignalName.RED_ZONE) == SignalMode.ENFORCE) {
                    if (refusal == null) {
                        refusal = new Refusal(ReasonCode.RED_ZONE, RED_ZONE_RETRY_MS);
                    }
                } else if (LogThrottle.shouldLog("shadow-zone-block:" + customerId, LOG_INTERVAL_MS)) {
                    log.info("[shadow] Red zone CRITICAL on {} {} would block; decision {} unchanged",
                            subject.dimension(), LogSanitizer.pseudonymize(subject.value()), trace.getDecisionId());
                }
            }
        }

        if (enumerationReply instanceof List<?> values && plan.getPrimary() != null) {
            Refusal enumeration = evaluateEnumeration(plan, number(values.get(0)), number(values.get(1)),
                    number(values.get(2)), now, trace);
            if (refusal == null) {
                refusal = enumeration;
            }
        }
        if (refusal != null) {
            trace.add(refusal.reason());
        }
        return Optional.ofNullable(refusal);
    }

    @Override
    public void afterDecision(FirewallPlan plan, boolean refusedByLimit, boolean allowed, String decisionId) {
        if (!plan.isActive()) {
            return;
        }
        if (refusedByLimit && plan.isOn(SignalName.TEMPORARY_BAN) && !plan.getSubjects().isEmpty()) {
            temporaryBanService.strike(plan.getCustomerId(), plan.getSubjects());
        }
        if (allowed && decisionId != null
                && (plan.isOn(SignalName.CREDENTIAL_STUFFING) || plan.isOn(SignalName.ENUMERATION))) {
            contextStore.put(decisionId, new DecisionContextStore.Context(plan.getCustomerId(), plan.getPolicy(),
                    plan.getCategory(), plan.getSubjects(), plan.getUserId(), plan.getPath()));
        }
    }

    @Override
    public boolean isTenantAnomalous(UUID customerId) {
        return stateCache.isAnomalous(FirewallKeys.tenantBaseline(customerId), System.currentTimeMillis());
    }

    private Refusal localRefusal(UUID customerId, List<Subject> subjects, Map<SignalName, SignalMode> modes,
                                 boolean bansOn, boolean zonesOn, long now, DecisionTrace trace) {
        for (Subject subject : subjects) {
            if (bansOn) {
                FirewallStateCache.Ban ban = stateCache.ban(FirewallKeys.ban(customerId, subject), now);
                if (ban != null && modes.get(ban.cause().signal()) == SignalMode.ENFORCE) {
                    trace.add(ban.cause().reason());
                    return new Refusal(ban.cause().reason(), ban.untilMs() - now);
                }
            }
            if (zonesOn) {
                FirewallStateCache.Zone zone = stateCache.zone(FirewallKeys.zone(customerId, subject), now);
                if (zone != null && zone.level() == RedZoneLevel.CRITICAL
                        && (zone.pinned() || modes.get(SignalName.RED_ZONE) == SignalMode.ENFORCE)) {
                    trace.add(ReasonCode.RED_ZONE);
                    return new Refusal(ReasonCode.RED_ZONE, RED_ZONE_RETRY_MS);
                }
            }
        }
        return null;
    }

    private Refusal evaluateEnumeration(FirewallPlan plan, long run, long distinct, long total, long now, DecisionTrace trace) {
        FirewallProperties.Enumeration config = firewallProperties.getEnumeration();
        boolean sequential = run >= config.getSequentialRun();
        boolean scanning = distinct >= config.getMinDistinctPaths() && distinct >= config.getMinDistinctRatio() * total;
        Subject subject = plan.getPrimary();
        if (!sequential && !scanning) {
            if (run >= Math.max(2, config.getSequentialRun() / 2)) {
                recordFinding(plan, subject, "ENUMERATION_PARTIAL", WATCH_POINTS, null, now);
            }
            return null;
        }
        String finding = sequential ? "ENUMERATION_SEQUENTIAL" : "ENUMERATION_SCAN";
        long banMs = recordFinding(plan, subject, finding, DETECTOR_POINTS, BanCause.ENUMERATION, now);
        if (plan.mode(SignalName.ENUMERATION) == SignalMode.ENFORCE) {
            return new Refusal(ReasonCode.ENUMERATION_SUSPECTED, banMs > 0 ? banMs : firewallProperties.getBan().getBase().toMillis());
        }
        if (LogThrottle.shouldLog("shadow-enum:" + plan.getCustomerId(), LOG_INTERVAL_MS)) {
            log.info("[shadow] {} on policy {} by {} {} (run {}, {} distinct paths of {}); decision {} unchanged", finding,
                    plan.getPolicy().getId(), subject.dimension(), LogSanitizer.pseudonymize(subject.value()), run, distinct,
                    total, trace.getDecisionId());
        }
        return null;
    }

    /**
     * Adds a finding to the subject's red zone and, for a full finding, raises a ban (recorded whatever the
     * mode; enforced only in ENFORCE). Throttled per subject and finding. Returns the ban length in ms.
     */
    long recordFinding(FirewallPlan plan, Subject subject, String finding, int points, BanCause banCause, long now) {
        UUID customerId = plan.getCustomerId();
        if (!stateCache.shouldRecordFinding(customerId + ":" + subject.id() + ":" + finding, FINDING_INTERVAL_MS, now)) {
            FirewallStateCache.Ban ban = stateCache.ban(FirewallKeys.ban(customerId, subject), now);
            return ban != null ? ban.untilMs() - now : 0L;
        }
        redZoneService.raise(customerId, subject, finding, points);
        return banCause != null ? temporaryBanService.ban(customerId, subject, banCause) : 0L;
    }

    private ScriptCall firewallCall(UUID customerId, List<String> baselineKeys, List<Subject> subjects) {
        FirewallProperties.Baseline baseline = firewallProperties.getBaseline();
        List<String> keys = new ArrayList<>(baselineKeys.size() + subjects.size() * 2);
        keys.addAll(baselineKeys);
        for (Subject subject : subjects) {
            keys.add(FirewallKeys.ban(customerId, subject));
        }
        for (Subject subject : subjects) {
            keys.add(FirewallKeys.zone(customerId, subject));
        }
        return new ScriptCall(firewallCheckScript, keys, List.of(
                String.valueOf(baseline.getInterval().toMillis()),
                String.valueOf(baseline.getAlpha()),
                String.valueOf(baseline.getAnomalyThreshold()),
                String.valueOf(baseline.getMinSamples()),
                String.valueOf(baseline.getMinCount()),
                String.valueOf(baseline.getHold().toMillis()),
                String.valueOf(baseline.getTtl().toMillis()),
                String.valueOf(baselineKeys.size()),
                String.valueOf(subjects.size())));
    }

    private ScriptCall enumerationCall(UUID customerId, UUID policyId, Subject subject, String rawPath) {
        String path = normalizePath(rawPath);
        Matcher matcher = TRAILING_ID.matcher(path);
        String id = matcher.find() ? matcher.group(1) : "-1";
        FirewallProperties.Enumeration config = firewallProperties.getEnumeration();
        return new ScriptCall(enumerationScript,
                List.of(FirewallKeys.enumerationState(customerId, policyId, subject),
                        FirewallKeys.enumerationPaths(customerId, policyId, subject)),
                List.of(String.valueOf(config.getWindow().toMillis()), id, String.valueOf(config.getMaxStep()),
                        HashUtil.hashSha256(path).substring(0, 16)));
    }

    /** Path without query string or fragment, lower-cased, at most 2048 characters. */
    static String normalizePath(String rawPath) {
        String path = rawPath.trim();
        int cut = path.indexOf('?');
        if (cut >= 0) {
            path = path.substring(0, cut);
        }
        cut = path.indexOf('#');
        if (cut >= 0) {
            path = path.substring(0, cut);
        }
        if (path.length() > 2048) {
            path = path.substring(0, 2048);
        }
        return path.toLowerCase();
    }

    private static boolean on(Map<SignalName, SignalMode> modes, SignalName signal) {
        SignalMode mode = modes.get(signal);
        return mode != null && mode != SignalMode.OFF;
    }

    private static void addIfPresent(List<Subject> subjects, Subject subject) {
        if (subject != null) {
            subjects.add(subject);
        }
    }

    private static long number(Object value) {
        return value instanceof Number n ? n.longValue() : 0L;
    }
}
