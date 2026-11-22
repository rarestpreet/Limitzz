package com.project.limiter.service.impl;

import com.project.limiter.config.FirewallProperties;
import com.project.limiter.exception.AbuseDetectedException;
import com.project.limiter.firewall.FirewallStateCache;
import com.project.limiter.firewall.InFlightTracker;
import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;
import com.project.limiter.service.AdaptiveProtectionService;
import com.project.limiter.service.LoadShedService;
import com.project.limiter.service.SignalModeResolver;
import com.project.limiter.utils.LogThrottle;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

@Slf4j
@Service
@RequiredArgsConstructor
public class LoadShedServiceImpl implements LoadShedService {

    private final InFlightTracker inFlightTracker;
    private final FirewallStateCache stateCache;
    private final FirewallProperties firewallProperties;
    private final SignalModeResolver signalModeResolver;
    private final AdaptiveProtectionService adaptiveProtectionService;

    private final AtomicLong shedGuests = new AtomicLong();
    private final AtomicLong shedTenants = new AtomicLong();

    @Override
    public int level() {
        FirewallProperties.LoadShed config = firewallProperties.getLoadShed();
        int inFlight = inFlightTracker.current();
        int level = 0;
        if (inFlight >= config.getAllInFlight()) {
            level = 3;
        } else if (inFlight >= config.getAnomalousTenantInFlight()) {
            level = 2;
        } else if (inFlight >= config.getGuestInFlight()) {
            level = 1;
        }
        long globalScore = stateCache.globalScore(System.currentTimeMillis());
        if (level == 0 && globalScore >= config.getExtremeThreshold() * 100) {
            level = 1;
        }
        return level;
    }

    @Override
    public boolean shouldShedTenant(UUID customerId) {
        int level = level();
        boolean shed = level >= 3 || (level >= 2 && adaptiveProtectionService.isTenantAnomalous(customerId));
        if (shed) {
            shedTenants.incrementAndGet();
            boolean enforce = mode() == SignalMode.ENFORCE;
            if (LogThrottle.shouldLog("load-shed-tenant", 10_000L)) {
                log.warn("{}Load shedding level {} ({} in flight): tenant traffic {}", enforce ? "" : "[shadow] ", level,
                        inFlightTracker.current(), enforce ? "shed" : "would be shed");
            }
        }
        return shed;
    }

    @Override
    public void guardGuest(boolean authenticated) {
        int level = level();
        if (level == 0 || (authenticated && level < 3)) {
            return;
        }
        shedGuests.incrementAndGet();
        boolean enforce = mode() == SignalMode.ENFORCE;
        if (LogThrottle.shouldLog("load-shed-guest", 10_000L)) {
            log.warn("{}Load shedding level {} ({} in flight): guest traffic {}", enforce ? "" : "[shadow] ", level,
                    inFlightTracker.current(), enforce ? "shed" : "would be shed");
        }
        if (enforce) {
            throw new AbuseDetectedException("The service is under heavy load. Please retry shortly.",
                    HttpStatus.SERVICE_UNAVAILABLE, firewallProperties.getLoadShed().getRetryAfterSeconds(), "LOAD_SHED");
        }
    }

    @Override
    public Map<String, Object> status() {
        Map<String, Object> status = new LinkedHashMap<>();
        status.put("mode", mode().name());
        status.put("level", level());
        status.put("inFlight", inFlightTracker.current());
        status.put("globalZ", stateCache.globalScore(System.currentTimeMillis()) / 100.0);
        status.put("shedGuests", shedGuests.get());
        status.put("shedTenantChecks", shedTenants.get());
        return status;
    }

    SignalMode mode() {
        return signalModeResolver.resolve(SignalName.LOAD_SHED, null, null);
    }
}
