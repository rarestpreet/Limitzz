package com.project.limiter.controller;

import com.project.limiter.dto.request.RateLimitCheckRequest;
import com.project.limiter.dto.response.RateLimitCheckResponse;
import com.project.limiter.dto.response.RateLimitGatewayDecision;
import com.project.limiter.exception.BadCredentialsException;
import com.project.limiter.service.RateLimitGatewayService;
import com.project.limiter.utils.ClientIpUtil;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Slf4j
@RestController
@RequestMapping("/v1")
@RequiredArgsConstructor
public class RateLimitGatewayController {

    private final RateLimitGatewayService rateLimitGatewayService;

    @PostMapping("/check")
    public ResponseEntity<RateLimitCheckResponse> checkRateLimit(
            @RequestHeader(value = "X-API-Key", required = false) String rawApiKey,
            @Valid @RequestBody RateLimitCheckRequest request,
            HttpServletRequest servletRequest) {

        if (rawApiKey == null || rawApiKey.isBlank()) {
            throw new BadCredentialsException("Missing 'X-API-Key' header");
        }

        String callerIp = ClientIpUtil.extractClientIp(servletRequest);
        RateLimitGatewayDecision decision = rateLimitGatewayService.checkRateLimit(rawApiKey.trim(), request, callerIp);

        log.info("Rate limit check on endpoint '{}' (userId='{}', clientIp='{}', projectId='{}') -> allowed={}, remaining={}/{}",
                request.getEndpoint(), request.getUserId(), request.getClientIp(), request.getProjectId(),
                decision.isAllowed(), decision.getRemaining(), decision.getLimit());

        HttpHeaders headers = new HttpHeaders();
        if (decision.getLimit() != null) {
            headers.set("X-RateLimit-Limit", String.valueOf(decision.getLimit()));
        }
        if (decision.getRemaining() != null) {
            headers.set("X-RateLimit-Remaining", String.valueOf(decision.getRemaining()));
        }
        if (decision.getResetSeconds() != null) {
            headers.set("X-RateLimit-Reset", String.valueOf(decision.getResetSeconds()));
        }
        if (decision.getRetryAfterSeconds() != null) {
            headers.set("Retry-After", String.valueOf(decision.getRetryAfterSeconds()));
        }
        if (decision.isDegraded()) {
            headers.set("X-RateLimit-Degraded", "true");
        }

        HttpStatus status = decision.isAllowed() ? HttpStatus.OK : HttpStatus.TOO_MANY_REQUESTS;
        return ResponseEntity.status(status).headers(headers).body(decision.getResponseBody());
    }
}
