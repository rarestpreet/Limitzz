package com.project.limiter.security;

import com.project.limiter.firewall.InFlightTracker;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/** Counts in-flight requests on /v1/** and the demo (/test/rate-limit/**) for load shedding. */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
@RequiredArgsConstructor
public class InFlightFilter extends OncePerRequestFilter {

    private final InFlightTracker inFlightTracker;

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String uri = request.getRequestURI();
        return !(uri.startsWith("/v1/") || uri.startsWith("/test/rate-limit/"));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        inFlightTracker.enter();
        try {
            filterChain.doFilter(request, response);
        } finally {
            inFlightTracker.exit();
        }
    }
}
