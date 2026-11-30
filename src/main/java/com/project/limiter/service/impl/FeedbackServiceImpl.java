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

import java.util.*;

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
    private static final int BAN_POINTS = 5;
    private static final Map<FeedbackOutcome.Kind, String> KIND_CODES = Map.of(
            FeedbackOutcome.Kind.SUCCESS, "S", FeedbackOutcome.Kind.FAILURE, "F", FeedbackOutcome.Kind.UNKNOWN_USER, "U",
            FeedbackOutcome.Kind.BAD_PASSWORD, "B", FeedbackOutcome.Kind.LOCKOUT, "L",
            FeedbackOutcome.Kind.SECOND_FACTOR_FAILURE, "M", FeedbackOutcome.Kind.RESET_REQUEST, "R");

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
                boolean authRoute = context.category() != null && AUTH_ROUTES.contains(context.category());
                boolean authOutcome = request.getOutcome() != null && request.getOutcome().isAuthentication();
                if (authRoute || authOutcome) {
                    authenticationSignals(context, request);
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

    /**
     * A5: authentication outcomes per IP and device (distinct usernames, failure ratio, unknown users, second-factor
     * failures, lockouts, reset requests) and per targeted account (failures from many addresses). Runs on login, OTP
     * and password-reset routes, and on any route when the app reports an authentication outcome code.
     */
    private void authenticationSignals(DecisionContextStore.Context context, FeedbackRequest request) {
        SignalMode mode = signalModeResolver.resolve(SignalName.CREDENTIAL_STUFFING, context.policy(), context.customerId());
        if (mode == SignalMode.OFF) {
            return;
        }
        FeedbackOutcome.Kind kind = request.getOutcome() != null
                ? request.getOutcome().kind()
                : (request.getStatusCode() == 401 || request.getStatusCode() == 403 ? FeedbackOutcome.Kind.FAILURE : FeedbackOutcome.Kind.SUCCESS);
        String code = KIND_CODES.get(kind);
        String user = context.userId() != null && !context.userId().isBlank() ? LogSanitizer.pseudonymize(context.userId()) : "";
        List<Subject> subjects = new ArrayList<>(2);
        Subject ip = null;
        for (Subject subject : context.subjects()) {
            if (subject.dimension() != RedZoneDimension.USER_ID) {
                subjects.add(subject);
            }
            if (subject.dimension() == RedZoneDimension.IP) {
                ip = subject;
            }
        }
        FirewallProperties.CredentialStuffing config = firewallProperties.getCredentialStuffing();
        String window = String.valueOf(config.getWindow().toMillis());
        List<ScriptCall> calls = new ArrayList<>(subjects.size() + 1);
        for (Subject subject : subjects) {
            calls.add(new ScriptCall(credentialStuffingScript,
                    List.of(FirewallKeys.stuffingCounters(context.customerId(), subject),
                            FirewallKeys.stuffingUsers(context.customerId(), subject)),
                    List.of(window, code, user)));
        }
        // Per account: failures on one real account from many addresses (targeted attack or password spraying)
        boolean perAccount = !user.isEmpty() && ip != null;
        if (perAccount) {
            calls.add(new ScriptCall(credentialStuffingScript,
                    List.of(FirewallKeys.accountCounters(context.customerId(), user), FirewallKeys.accountIps(context.customerId(), user)),
                    List.of(window, code, LogSanitizer.pseudonymize(ip.value()))));
        }
        if (calls.isEmpty()) {
            return;
        }
        List<Object> replies = scriptRunner.executeAll(calls);
        for (int i = 0; i < subjects.size(); i++) {
            evaluateCaller(context, subjects.get(i), counts(replies.get(i)), kind, mode, config);
        }
        if (perAccount) {
            AuthCounts account = counts(replies.get(replies.size() - 1));
            if (account.failures() >= config.getTargetedAccountFailures() && account.distinct() >= config.getTargetedAccountMinIps()) {
                // Watch only (0 points): throttling the account would lock its real owner out
                finding(context.customerId(), Subject.of(RedZoneDimension.USER_ID, context.userId()), "ACCOUNT_TARGETED",
                        0, null, mode, account.attempts(), account.failures(), account.distinct());
            }
        }
    }

    private void evaluateCaller(DecisionContextStore.Context context, Subject subject, AuthCounts c, FeedbackOutcome.Kind kind,
                                SignalMode mode, FirewallProperties.CredentialStuffing config) {
        UUID customerId = context.customerId();
        double failureRatio = c.attempts() > 0 ? (double) c.failures() / c.attempts() : 0.0;
        double unknownRatio = c.attempts() > 0 ? (double) c.unknownUsers() / c.attempts() : 0.0;

        if (c.attempts() >= config.getMinAttempts() && c.distinct() >= config.getMinDistinctUsers()
                && failureRatio >= config.getMinFailureRatio()) {
            finding(customerId, subject, "CREDENTIAL_STUFFING", DETECTOR_POINTS, BanCause.CREDENTIAL_STUFFING, mode,
                    c.attempts(), c.failures(), c.distinct());
        } else if (c.attempts() >= config.getMinAttempts() && unknownRatio >= config.getMinUnknownUserRatio() && c.distinct() >= 3) {
            // Combo lists are full of accounts that do not exist here: a strong sign even with few distinct names
            finding(customerId, subject, "CREDENTIAL_STUFFING_UNKNOWN_USERS", DETECTOR_POINTS, BanCause.CREDENTIAL_STUFFING, mode,
                    c.attempts(), c.unknownUsers(), c.distinct());
        } else if (c.attempts() >= Math.max(2, config.getMinAttempts() / 2)
                && c.distinct() >= Math.max(2, config.getMinDistinctUsers() / 2) && failureRatio >= config.getMinFailureRatio()) {
            finding(customerId, subject, "CREDENTIAL_STUFFING_PARTIAL", WATCH_POINTS, null, mode,
                    c.attempts(), c.failures(), c.distinct());
        }

        if (c.secondFactorFailures() >= config.getMaxSecondFactorFailures()) {
            finding(customerId, subject, "SECOND_FACTOR_GUESSING", DETECTOR_POINTS, BanCause.CREDENTIAL_STUFFING, mode,
                    c.attempts(), c.secondFactorFailures(), c.distinct());
        }
        if (c.lockouts() >= config.getMinLockouts()) {
            finding(customerId, subject, "ACCOUNT_LOCKOUTS", BAN_POINTS, null, mode, c.attempts(), c.lockouts(), c.distinct());
        }
        if (c.resets() >= config.getMinResetRequests() && c.distinct() >= config.getMinDistinctUsers()) {
            finding(customerId, subject, "PASSWORD_RESET_FLOOD", BAN_POINTS, null, mode, c.attempts(), c.resets(), c.distinct());
        }
        // A success from a caller that has mostly been failing across several usernames: the attack may have found a
        // working password. (One user mistyping their own password, then succeeding, has a single username: no finding.)
        if (kind == FeedbackOutcome.Kind.SUCCESS && c.failures() >= Math.max(2, config.getMinAttempts() / 2)
                && c.distinct() >= Math.max(2, config.getMinDistinctUsers() / 2) && failureRatio >= config.getMinFailureRatio()) {
            finding(customerId, subject, "LOGIN_AFTER_FAILURES", DETECTOR_POINTS, null, mode, c.attempts(), c.failures(), c.distinct());
            Subject account = Subject.of(RedZoneDimension.USER_ID, context.userId());
            if (account != null) {
                finding(customerId, account, "POSSIBLE_ACCOUNT_TAKEOVER", 0, null, mode, c.attempts(), c.failures(), c.distinct());
            }
        }
    }

    private record AuthCounts(long attempts, long failures, long distinct, long unknownUsers, long badPasswords, long lockouts,
                              long secondFactorFailures, long resets, long successes) {
    }

    private static AuthCounts counts(Object reply) {
        List<?> v = (List<?>) reply;
        long[] n = new long[9];
        for (int i = 0; i < n.length && i < v.size(); i++) {
            n[i] = ((Number) v.get(i)).longValue();
        }
        return new AuthCounts(n[0], n[1], n[2], n[3], n[4], n[5], n[6], n[7], n[8]);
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
