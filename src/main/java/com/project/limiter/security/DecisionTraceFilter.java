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
 * Starts a DecisionTrace for every POST /v1/check before body validation runs, so even a request
 * rejected as invalid gets a decisionId and reason codes.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 1)
public class DecisionTraceFilter extends OncePerRequestFilter {

    public static final String CHECK_PATH = "/v1/check";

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

    public static boolean isDecisionRequest(HttpServletRequest request) {
        return "POST".equalsIgnoreCase(request.getMethod()) && CHECK_PATH.equals(request.getRequestURI());
    }
}
