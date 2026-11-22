package com.project.limiter.service;

import com.project.limiter.dto.request.PinRedZoneRequest;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.dto.response.RedZoneEventResponse;
import com.project.limiter.dto.response.RedZoneResponse;
import com.project.limiter.firewall.Subject;
import com.project.limiter.model.enums.RedZoneDimension;
import com.project.limiter.model.enums.RedZoneLevel;
import org.springframework.data.domain.Pageable;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Red zones (A7): per tenant, (dimension, value) entries with a level, findings, first / last seen and expiry.
 * Hot state lives in Redis; level changes and operator actions are appended to PostgreSQL asynchronously.
 */
public interface RedZoneService {

    /** Adds a detector finding; returns the level after it (NONE if Redis failed). Never throws. */
    RedZoneLevel raise(UUID customerId, Subject subject, String reason, int points);

    RedZoneResponse pin(UUID customerId, PinRedZoneRequest request, String actor);

    /** Removes the zone and any ban, strikes and escalation on the subject. Returns true if a zone existed. */
    boolean clear(UUID customerId, RedZoneDimension dimension, String value, String actor, String note);

    /** Most recently active first. */
    List<RedZoneResponse> list(UUID customerId, int limit);

    PageResponse<RedZoneEventResponse> history(UUID customerId, Pageable pageable);

    /** Pending, written, dropped (queue full) and failed (database error) history rows. */
    Map<String, Long> historyStats();

    static String actionOf(RedZoneLevel level) {
        return switch (level) {
            case CRITICAL -> "BLOCK";
            case ELEVATED -> "THROTTLE";
            default -> "OBSERVE";
        };
    }
}
