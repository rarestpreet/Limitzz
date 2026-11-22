package com.project.limiter.service;

import com.project.limiter.firewall.Subject;
import com.project.limiter.model.enums.BanCause;

import java.util.List;
import java.util.UUID;

/**
 * Temporary bans (A3): each repeat doubles the ban up to a maximum, and one escalation level is forgiven per
 * decay period without a ban. Bans are recorded whatever the signal mode; /v1/check enforces them only when
 * the signal of their cause is ENFORCE, and I4 allow overrides always win (they are checked first).
 */
public interface TemporaryBanService {

    /** Counts one refused request for each subject; a subject that reaches the threshold is banned. Never throws. */
    void strike(UUID customerId, List<Subject> subjects);

    /** Bans a subject now (detector finding). Returns the ban length in ms, 0 if already banned or Redis failed. */
    long ban(UUID customerId, Subject subject, BanCause cause);
}
