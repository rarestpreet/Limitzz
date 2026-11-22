package com.project.limiter.dto.response;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.Map;

/** One active red zone with its findings and, if any, the temporary ban on the same subject. */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@JsonInclude(JsonInclude.Include.NON_NULL)
public class RedZoneResponse {

    private String dimension;
    private String value;
    private String level;
    /** What the level does now: OBSERVE, THROTTLE or BLOCK (BLOCK also covers the reserved challenge rung). */
    private String action;
    private boolean pinned;
    private long score;
    private Map<String, Long> reasons;
    private String firstSeen;
    private String lastSeen;
    /** Null when pinned without expiry. */
    private String expiresAt;
    private String bannedUntil;
    private String banReason;
}
