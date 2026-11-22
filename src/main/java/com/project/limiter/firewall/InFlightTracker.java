package com.project.limiter.firewall;

import org.springframework.stereotype.Component;

import java.util.concurrent.atomic.AtomicInteger;

/** Requests currently being processed on the decision and demo paths (input to load shedding, A8). */
@Component
public class InFlightTracker {

    private final AtomicInteger inFlight = new AtomicInteger();

    public int enter() {
        return inFlight.incrementAndGet();
    }

    public void exit() {
        inFlight.decrementAndGet();
    }

    public int current() {
        return inFlight.get();
    }
}
