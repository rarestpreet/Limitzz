package com.project.limiter.service;

import com.project.limiter.model.enums.WatchReason;
import com.project.limiter.model.enums.WatchSubjectType;

import java.util.List;
import java.util.Map;

/**
 * Watchlist of suspicious subjects (devices, IP ranges, device signals, guests, email domains). Entries carry
 * reasons, counts and first / last seen, expire after a quiet period, and are bounded in number. Marking never
 * blocks; it is the evidence detectors and operators act on ("watch" level of the planned red zones).
 */
public interface WatchlistService {

    /** Records an observation; never throws (the request path must not fail because of the watchlist). */
    void mark(WatchSubjectType type, String subject, WatchReason reason);

    /** Most recently seen entries first. */
    List<Map<String, Object>> list(int limit);

    /** Removes one entry, e.g. after an operator confirmed a false positive. Returns true if it existed. */
    boolean remove(WatchSubjectType type, String subject);
}
