package com.project.limiter.model.enums;

/**
 * Kinds of routes attackers target first. NONE explicitly opts a policy out of sensitive-route handling.
 */
public enum SensitiveRouteCategory {
    AUTH_LOGIN,
    AUTH_OTP,
    AUTH_SIGNUP,
    PASSWORD_RESET,
    SEARCH,
    CHECKOUT,
    NONE
}
