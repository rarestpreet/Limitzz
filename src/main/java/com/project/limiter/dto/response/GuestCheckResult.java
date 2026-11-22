package com.project.limiter.dto.response;

/**
 * Demo check outcome plus the visitor's remaining free checks (null when unknown, e.g. during an outage).
 */
public record GuestCheckResult(Decision decision, Long guestQuotaRemaining) {
}
