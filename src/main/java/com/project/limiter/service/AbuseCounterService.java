package com.project.limiter.service;

import java.time.Duration;
import java.util.List;

/**
 * Fixed-window counters for abuse detectors, several in one Redis round-trip.
 */
public interface AbuseCounterService {

    /** One counter to increment: Redis key, window and the limit it is compared with. */
    record Counter(String key, Duration window, long limit) {
    }

    /** Result per counter, in order: the new count, the ms left in its window, and whether it is over the limit. */
    record Count(Counter counter, long count, long windowRemainingMs) {
        public boolean exceeded() {
            return count > counter.limit();
        }
    }

    /** Increments all counters; returns an empty list when Redis is unavailable (detectors then do nothing). */
    List<Count> increment(List<Counter> counters);
}
