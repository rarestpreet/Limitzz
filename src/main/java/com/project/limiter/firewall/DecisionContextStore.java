package com.project.limiter.firewall;

import com.project.limiter.config.FirewallProperties;
import com.project.limiter.model.Policy;
import com.project.limiter.model.enums.SensitiveRouteCategory;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Remembers recent /v1/check decisions in memory so POST /v1/feedback can be linked to them by decisionId (A4).
 * Two generations rotate every half TTL, so an entry lives between TTL/2 and TTL; the number of entries is
 * capped (when full, the oldest generation is dropped). Feedback consumes its context (one report per
 * decision). Contexts are not shared between instances: feedback must reach the instance that decided, which
 * holds with one active backend (blue-green switches lose at most one TTL of links).
 */
@Component
@RequiredArgsConstructor
public class DecisionContextStore {

    public record Context(UUID customerId, Policy policy, SensitiveRouteCategory category, List<Subject> subjects,
                          String userId, String path) {
    }

    private final FirewallProperties firewallProperties;

    private volatile Map<String, Context> current = new ConcurrentHashMap<>();
    private volatile Map<String, Context> previous = new ConcurrentHashMap<>();
    private volatile long generationStartMs = System.currentTimeMillis();

    public void put(String decisionId, Context context) {
        rotateIfDue();
        int max = firewallProperties.getFeedback().getMaxContexts();
        if (current.size() + previous.size() >= max) {
            // Full: forget the oldest generation rather than the newest decisions (feedback usually follows within
            // seconds, so recent decisions are the ones worth keeping)
            synchronized (this) {
                if (current.size() + previous.size() >= max) {
                    previous = current;
                    current = new ConcurrentHashMap<>();
                    generationStartMs = System.currentTimeMillis();
                }
            }
        }
        current.put(decisionId, context);
    }

    /** Returns and forgets the context, or null when unknown, expired or already used. */
    public Context take(String decisionId) {
        rotateIfDue();
        Context context = current.remove(decisionId);
        return context != null ? context : previous.remove(decisionId);
    }

    public int size() {
        return current.size() + previous.size();
    }

    private void rotateIfDue() {
        long half = firewallProperties.getFeedback().getContextTtl().toMillis() / 2;
        long now = System.currentTimeMillis();
        if (now - generationStartMs < half) {
            return;
        }
        synchronized (this) {
            if (now - generationStartMs < half) {
                return;
            }
            previous = current;
            current = new ConcurrentHashMap<>();
            generationStartMs = now;
        }
    }
}
