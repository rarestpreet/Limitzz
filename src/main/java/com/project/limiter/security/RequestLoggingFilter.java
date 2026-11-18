package com.project.limiter.security;

import com.project.limiter.utils.LogThrottle;

import com.project.limiter.utils.ClientIpUtil;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.UUID;

@Slf4j
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestLoggingFilter extends OncePerRequestFilter {

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        long startTime = System.currentTimeMillis();
        String requestId = UUID.randomUUID().toString().substring(0, 8);
        String clientIp = ClientIpUtil.extractClientIp(request);
        String method = request.getMethod();
        String uri = request.getRequestURI();
        String queryString = request.getQueryString();
        String fullPath = (queryString != null && !queryString.isBlank()) ? uri + "?" + queryString : uri;
        // /v1/check is the hot path: one line per request at INFO would dominate CPU and disk under load
        boolean hotPath = DecisionTraceFilter.isDecisionRequest(request);

        try {
            MDC.put("requestId", requestId);
            MDC.put("clientIp", clientIp);
            MDC.put("requestMethod", method);
            MDC.put("requestURI", fullPath);

            if (hotPath) {
                log.debug("Incoming request from IP: {}", clientIp);
            } else {
                log.info("Incoming request from IP: {}", clientIp);
            }

            filterChain.doFilter(request, response);
        } catch (Exception e) {
            log.warn("Exception occurred processing request: {}", e.getMessage(), e);
            throw e;
        } finally {
            long duration = System.currentTimeMillis() - startTime;
            int status = response.getStatus();

            if (hotPath) {
                logDecisionCompletion(status, duration, clientIp);
            } else if (status >= 400) {
                log.warn("Completed with status {} in {} ms for IP: {}", status, duration, clientIp);
            } else {
                log.info("Completed with status {} in {} ms for IP: {}", status, duration, clientIp);
            }

            MDC.clear();
        }
    }

    /**
     * Allowed and rate-limited checks are normal outcomes and go to DEBUG. Other failures (bad key, IP not
     * allowed, quota, server errors) are logged at WARN at most once a minute per status.
     */
    private static void logDecisionCompletion(int status, long duration, String clientIp) {
        if (status < 400 || status == 429) {
            log.debug("Completed with status {} in {} ms for IP: {}", status, duration, clientIp);
        } else if (LogThrottle.shouldLog("completed:" + status, 60_000L)) {
            log.warn("Completed with status {} in {} ms for IP: {} (repeats within a minute are logged at DEBUG)",
                    status, duration, clientIp);
        } else {
            log.debug("Completed with status {} in {} ms for IP: {}", status, duration, clientIp);
        }
    }
}
