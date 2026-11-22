package com.project.limiter.firewall;

import com.project.limiter.model.enums.ReasonCode;

/** A request refused by the adaptive protection: the reason code and how long the caller should wait. */
public record Refusal(ReasonCode reason, long retryAfterMs) {
}
