package com.project.limiter.model.enums;

/**
 * What an API key may be used for. CHECK: /v1/check, /v1/feedback (every key). MANAGE: create, read and update
 * projects and policies, and auto-create policies from /v1/check (granted explicitly).
 */
public enum ApiKeyScope {
    CHECK,
    MANAGE
}
