package com.project.limiter.model.enums;

/** Channel a project or policy was created through. */
public enum CreatedVia {
    /** Console or another signed-in session. */
    CONSOLE,
    /** Management API with an API key (SDK). */
    API,
    /** Created on the fly by /v1/check with createIfNotExist. */
    AUTO
}
