package com.project.limiter.service.impl;

import com.project.limiter.algorithm.RedisScriptRunner;
import com.project.limiter.algorithm.ScriptCall;
import com.project.limiter.config.FirewallProperties;
import com.project.limiter.dto.request.FeedbackRequest;
import com.project.limiter.dto.response.FeedbackResponse;
import com.project.limiter.exception.BadCredentialsException;
import com.project.limiter.firewall.DecisionContextStore;
import com.project.limiter.firewall.FirewallKeys;
import com.project.limiter.firewall.FirewallStateCache;
import com.project.limiter.firewall.Subject;
import com.project.limiter.model.ApiKey;
import com.project.limiter.model.enums.BanCause;
import com.project.limiter.model.enums.FeedbackOutcome;
import com.project.limiter.model.enums.RedZoneDimension;
import com.project.limiter.model.enums.SensitiveRouteCategory;
import com.project.limiter.model.enums.ServiceName;
import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;
import com.project.limiter.service.ApiKeyService;
import com.project.limiter.service.FeedbackService;
import com.project.limiter.service.RedZoneService;
import com.project.limiter.service.ServiceHealthRegistry;
import com.project.limiter.service.SignalModeResolver;
import com.project.limiter.service.TemporaryBanService;
import com.project.limiter.utils.LogSanitizer;
import com.project.limiter.utils.LogThrottle;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class FeedbackServiceImpl implements FeedbackService {

    private static final Set<SensitiveRouteCategory> AUTH_ROUTES =
            EnumSet.of(SensitiveRouteCategory.AUTH_LOGIN, SensitiveRouteCategory.AUTH_OTP, SensitiveRouteCategory.PASSWORD_RESET);
    private static final long LOG_INTERVAL_MS = 60_000L;
    private static final long FINDING_INTERVAL_MS = 10_000L;
    private static final int DETECTOR_POINTS = 10;
    private static final int WATCH_POINTS = 1;

    private final ApiKeyService apiKeyService;
    private final DecisionContextStore contextStore;
    private final SignalModeResolver signalModeResolver;
    private final ServiceHealthRegistry serviceHealthRegistry;
    private final RedisScriptRunner scriptRunner;
    private final RedisScript<List> credentialStuffingScript;
    private final RedisScript<List> outcomeCountScript;
    private final FirewallProperties firewallProperties;
    private final FirewallStateCache stateCache;
    private final RedZoneService redZoneService;
    private final TemporaryBanService temporaryBanService;

    @Override
    public FeedbackResponse accept(String rawApiKey, FeedbackRequest request) {
        if (rawApiKey == null || rawApiKey.isBlank()) {
            throw new BadCredentialsException("Missing 'X-API-Key' header");
        }
        ApiKey apiKey = apiKeyService.authenticateApiKey(rawApiKey.trim());
        if (apiKey == null) {
            throw new BadCredentialsException("Invalid, expired, or inactive API key");
        }
        if (request.getOutcome() == null && request.getStatusCode() == null) {
            throw new IllegalArgumentException("Send outcome (SUCCESS or FAILURE), statusCode, or both");
        }
        UUID customerId = apiKey.getCustomer().getId();
        DecisionContextStore.Context context = contextStore.take(request.getDecisionId());
        boolean linked = context != null && context.customerId().equals(customerId);
        if (context != null && !linked) {
            // Another tenant's decision: put nothing back and reveal nothing (the context is consumed)
            return FeedbackResponse.builder().decisionId(request.getDecisionId()).accepted(true).linked(false).build();
        }
        if (linked && serviceHealthRegistry.isServiceUp(ServiceName.REDIS)) {
            try {
                if (context.category() != null && AUTH_ROUTES.contains(context.category())) {
                    credentialStuffing(context, request);
                }
                if (request.getStatusCode() != null) {
                    notFoundRatio(context, request.getStatusCode());
                }
            } catch (Exception ex) {
                serviceHealthRegistry.recordFailure(ServiceName.REDIS, ex.getMessage());
                if (LogThrottle.shouldLog("feedback-error", 10_000L)) {
                    log.warn("Could not apply feedback for tenant {}: {}", customerId, ex.getMessage());
                }
            }
        }
        return FeedbackResponse.builder().decisionId(request.getDecisionId()).accepted(true).linked(linked).build();
    }

    /** A5: distinct usernames and failure ratio per IP and device on login, OTP and password-reset routes. */
    private void credentialStuffing(DecisionContextStore.Context context, FeedbackRequest request) {
        SignalMode mode = signalModeResolver.resolve(SignalName.CREDENTIAL_STUFFING, context.policy(), context.customerId());
        if (mode == SignalMode.OFF) {
            return;
        }
        boolean failure = request.getOutcome() != null
                ? request.getOutcome() == FeedbackOutcome.FAILURE
                : request.getStatusCode() == 401 || request.getStatusCode() == 403;
        String user = context.userId() != null && !context.userId().isBlank() ? LogSanitizer.pseudonymize(context.userId()) : "";
        List<Subject> subjects = new ArrayList<>(2);
        for (Subject subject : context.subjects()) {
            if (subject.dimension() != RedZoneDimension.USER_ID) {
                subjects.add(subject);
            }
        }
        if (subjects.isEmpty()) {
            return;
        }
        FirewallProperties.CredentialStuffing config = firewallProperties.getCredentialStuffing();
        List<ScriptCall> calls = new ArrayList<>(subjects.size());
        for (Subject subject : subjects) {
            calls.add(new ScriptCall(credentialStuffingScript,
                    List.of(FirewallKeys.stuffingCounters(context.customerId(), subject),
                            FirewallKeys.stuffingUsers(context.customerId(), subject)),
                    List.of(String.valueOf(config.getWindow().toMillis()), failure ? "1" : "0", user)));
        }
        List<Object> replies = scriptRunner.executeAll(calls);
        for (int i = 0; i < subjects.size(); i++) {
            List<?> values = (List<?>) replies.get(i);
            long attempts = ((Number) values.get(0)).longValue();
            long failures = ((Number) values.get(1)).longValue();
            long distinct = ((Number) values.get(2)).longValue();
            double ratio = attempts > 0 ? (double) failures / attempts : 0.0;
            Subject subject = subjects.get(i);
            if (attempts >= config.getMinAttempts() && distinct >= config.getMinDistinctUsers()
                    && ratio >= config.getMinFailureRatio()) {
                finding(context.customerId(), subject, "CREDENTIAL_STUFFING", DETECTOR_POINTS, BanCause.CREDENTIAL_STUFFING, mode,
                        attempts, failures, distinct);
            } else if (attempts >= Math.max(2, config.getMinAttempts() / 2)
                    && distinct >= Math.max(2, config.getMinDistinctUsers() / 2) && ratio >= config.getMinFailureRatio()) {
                finding(context.customerId(), subject, "CREDENTIAL_STUFFING_PARTIAL", WATCH_POINTS, null, mode,
                        attempts, failures, distinct);
            }
        }
    }

    /** A6: share of 404s per caller and route. */
    private void notFoundRatio(DecisionContextStore.Context context, int statusCode) {
        SignalMode mode = signalModeResolver.resolve(SignalName.ENUMERATION, context.policy(), context.customerId());
        if (mode == SignalMode.OFF || context.subjects().isEmpty()) {
            return;
        }
        Subject subject = context.subjects().get(0);
        FirewallProperties.Enumeration config = firewallProperties.getEnumeration();
        List<?> values = (List<?>) scriptRunner.execute(new ScriptCall(outcomeCountScript,
                List.of(FirewallKeys.notFoundCounters(context.customerId(), context.policy().getId(), subject)),
                List.of(String.valueOf(config.getWindow().toMillis()), statusCode == 404 ? "1" : "0")));
        long total = ((Number) values.get(0)).longValue();
        long misses = ((Number) values.get(1)).longValue();
        if (total >= config.getMinNotFoundSamples() && misses >= config.getMaxNotFoundRatio() * total) {
            finding(context.customerId(), subject, "ENUMERATION_NOT_FOUND", DETECTOR_POINTS, BanCause.ENUMERATION, mode,
                    total, misses, 0L);
        }
    }

    private void finding(UUID customerId, Subject subject, String finding, int points, BanCause banCause, SignalMode mode,
                         long a, long b, long c) {
        long now = System.currentTimeMillis();
        if (!stateCache.shouldRecordFinding(customerId + ":" + subject.id() + ":" + finding, FINDING_INTERVAL_MS, now)) {
            return;
        }
        redZoneService.raise(customerId, subject, finding, points);
        if (banCause != null) {
            temporaryBanService.ban(customerId, subject, banCause);
        }
        if (LogThrottle.shouldLog("finding:" + finding + ":" + customerId, LOG_INTERVAL_MS)) {
            log.warn("{}{} for tenant {} on {} {} ({} / {} / {})", mode == SignalMode.ENFORCE ? "" : "[shadow] ", finding,
                    customerId, subject.dimension(), LogSanitizer.pseudonymize(subject.value()), a, b, c);
        }
    }
}
