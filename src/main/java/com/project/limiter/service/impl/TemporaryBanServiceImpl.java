package com.project.limiter.service.impl;

import com.project.limiter.algorithm.RedisScriptRunner;
import com.project.limiter.algorithm.ScriptCall;
import com.project.limiter.config.FirewallProperties;
import com.project.limiter.firewall.FirewallKeys;
import com.project.limiter.firewall.FirewallStateCache;
import com.project.limiter.firewall.Subject;
import com.project.limiter.model.enums.BanCause;
import com.project.limiter.service.RedZoneService;
import com.project.limiter.service.TemporaryBanService;
import com.project.limiter.utils.LogSanitizer;
import com.project.limiter.utils.LogThrottle;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class TemporaryBanServiceImpl implements TemporaryBanService {

    /** Red zone points for a ban raised by repeated refusals (a detector finding adds its own points). */
    private static final int BAN_POINTS = 5;

    private final RedisScriptRunner scriptRunner;
    private final RedisScript<List> banEscalateScript;
    private final FirewallProperties firewallProperties;
    private final FirewallStateCache stateCache;
    private final RedZoneService redZoneService;

    @Override
    public void strike(UUID customerId, List<Subject> subjects) {
        if (subjects.isEmpty()) {
            return;
        }
        List<ScriptCall> calls = new ArrayList<>(subjects.size());
        for (Subject subject : subjects) {
            calls.add(call(customerId, subject, "strike", BanCause.REPEATED_REFUSALS));
        }
        try {
            List<Object> replies = scriptRunner.executeAll(calls);
            for (int i = 0; i < subjects.size(); i++) {
                long banMs = banMs(replies.get(i));
                if (banMs > 0) {
                    onBanned(customerId, subjects.get(i), banMs, BanCause.REPEATED_REFUSALS, level(replies.get(i)));
                    redZoneService.raise(customerId, subjects.get(i), BanCause.REPEATED_REFUSALS.reason().name(), BAN_POINTS);
                }
            }
        } catch (Exception ex) {
            if (LogThrottle.shouldLog("ban-strike-error", 10_000L)) {
                log.warn("Could not count refusals toward temporary bans for tenant {}: {}", customerId, ex.getMessage());
            }
        }
    }

    @Override
    public long ban(UUID customerId, Subject subject, BanCause cause) {
        try {
            Object reply = scriptRunner.execute(call(customerId, subject, "ban", cause));
            long banMs = banMs(reply);
            if (banMs > 0) {
                onBanned(customerId, subject, banMs, cause, level(reply));
            }
            return banMs;
        } catch (Exception ex) {
            if (LogThrottle.shouldLog("ban-raise-error", 10_000L)) {
                log.warn("Could not raise temporary ban ({}) for tenant {}: {}", cause, customerId, ex.getMessage());
            }
            return 0L;
        }
    }

    private void onBanned(UUID customerId, Subject subject, long banMs, BanCause cause, long level) {
        stateCache.putBan(FirewallKeys.ban(customerId, subject), System.currentTimeMillis() + banMs, cause);
        log.warn("[ban] tenant {} {} {} banned for {} s ({}, escalation level {})", customerId, subject.dimension(),
                LogSanitizer.pseudonymize(subject.value()), banMs / 1000, cause, level);
    }

    private ScriptCall call(UUID customerId, Subject subject, String mode, BanCause cause) {
        FirewallProperties.Ban config = firewallProperties.getBan();
        return new ScriptCall(banEscalateScript,
                List.of(FirewallKeys.strikes(customerId, subject), FirewallKeys.ban(customerId, subject),
                        FirewallKeys.escalation(customerId, subject)),
                List.of(mode, String.valueOf(config.getStrikeWindow().toMillis()), String.valueOf(config.getStrikeThreshold()),
                        String.valueOf(config.getBase().toMillis()), String.valueOf(config.getMax().toMillis()),
                        String.valueOf(config.getDecay().toMillis()), String.valueOf(cause.code())));
    }

    private static long banMs(Object reply) {
        return ((Number) ((List<?>) reply).get(0)).longValue();
    }

    private static long level(Object reply) {
        return ((Number) ((List<?>) reply).get(1)).longValue();
    }
}
