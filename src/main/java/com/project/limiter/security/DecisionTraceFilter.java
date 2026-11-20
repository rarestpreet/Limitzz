package com.project.limiter.security;

import com.project.limiter.model.decision.DecisionTrace;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * Starts a DecisionTrace for every POST /v1/check and /v1/trial/check before body validation runs, so even
 * a request rejected as invalid gets a decisionId and reason codes.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 1)
public class DecisionTraceFilter extends OncePerRequestFilter {

    public static final String CHECK_PATH = "/v1/check";
    public static final String TRIAL_CHECK_PATH = "/v1/trial/check";

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !isDecisionRequest(request);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        DecisionTrace trace = new DecisionTrace();
        request.setAttribute(DecisionTrace.REQUEST_ATTRIBUTE, trace);
        MDC.put(DecisionTrace.MDC_KEY, trace.getDecisionId());
        try {
            filterChain.doFilter(request, response);
        } finally {
            MDC.remove(DecisionTrace.MDC_KEY);
        }
    }

    /** Requests that produce a decision (production check and the console's trial check). */
    public static boolean isDecisionRequest(HttpServletRequest request) {
        return "POST".equalsIgnoreCase(request.getMethod())
                && (CHECK_PATH.equals(request.getRequestURI()) || TRIAL_CHECK_PATH.equals(request.getRequestURI()));
    }

    /** The production hot path only (high volume, logged at DEBUG). */
    public static boolean isHotPath(HttpServletRequest request) {
        return "POST".equalsIgnoreCase(request.getMethod()) && CHECK_PATH.equals(request.getRequestURI());
    }
}
