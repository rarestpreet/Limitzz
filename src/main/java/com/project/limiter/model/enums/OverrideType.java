package com.project.limiter.model.enums;

/** DENY refuses matching requests; ALLOW exempts them from rate limits and detectors (plan quotas still apply). */
public enum OverrideType {
    ALLOW,
    DENY
}
