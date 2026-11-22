package com.project.limiter.model.enums;

/**
 * Why a temporary ban was raised. The numeric code is what Redis stores, the reason code is what /v1/check
 * returns, and the signal decides whether the ban is enforced or only logged.
 */
public enum BanCause {
    REPEATED_REFUSALS(1, ReasonCode.TEMPORARY_BAN, SignalName.TEMPORARY_BAN),
    CREDENTIAL_STUFFING(2, ReasonCode.CREDENTIAL_STUFFING, SignalName.CREDENTIAL_STUFFING),
    ENUMERATION(3, ReasonCode.ENUMERATION_SUSPECTED, SignalName.ENUMERATION),
    OPERATOR(4, ReasonCode.TEMPORARY_BAN, SignalName.RED_ZONE);

    private final int code;
    private final ReasonCode reason;
    private final SignalName signal;

    BanCause(int code, ReasonCode reason, SignalName signal) {
        this.code = code;
        this.reason = reason;
        this.signal = signal;
    }

    public int code() {
        return code;
    }

    public ReasonCode reason() {
        return reason;
    }

    public SignalName signal() {
        return signal;
    }

    public static BanCause ofCode(long code) {
        for (BanCause cause : values()) {
            if (cause.code == code) {
                return cause;
            }
        }
        return REPEATED_REFUSALS;
    }
}
