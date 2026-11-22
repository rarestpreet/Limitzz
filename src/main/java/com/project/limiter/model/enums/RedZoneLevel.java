package com.project.limiter.model.enums;

/**
 * Red zone levels (A7) and the rung of the escalation ladder each one applies:
 * WATCH observes only, ELEVATED throttles (limits x throttle factor), CRITICAL blocks. The "challenge" rung
 * sits between throttle and block and is reserved until challenges exist (D4); until then CRITICAL blocks.
 */
public enum RedZoneLevel {
    NONE,
    WATCH,
    ELEVATED,
    CRITICAL;

    public static RedZoneLevel ofOrdinal(long ordinal) {
        RedZoneLevel[] values = values();
        return ordinal >= 0 && ordinal < values.length ? values[(int) ordinal] : NONE;
    }
}
