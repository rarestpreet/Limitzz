package com.project.limiter.model.enums;

/**
 * Rollout mode of a protection signal.
 * OFF: not evaluated. SHADOW: evaluated and logged, never changes the response. ENFORCE: applied.
 */
public enum SignalMode {
    OFF,
    SHADOW,
    ENFORCE
}
