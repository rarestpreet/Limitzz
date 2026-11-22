package com.project.limiter.model.enums;

/** What a red zone or temporary ban is attached to: the end user's IP, the user id, or the opted-in device fingerprint. */
public enum RedZoneDimension {
    IP,
    USER_ID,
    DEVICE
}
