package com.project.limiter.controller;

import com.project.limiter.model.decision.DecisionTrace;
import com.project.limiter.utils.LogSanitizer;
import jakarta.servlet.http.HttpServletRequest;

import com.project.limiter.dto.request.TrialCheckRequest;
import com.project.limiter.dto.response.RateLimitCheckResponse;
import com.project.limiter.dto.response.TrialRateLimitDecision;
import com.project.limiter.model.Customer;
import com.project.limiter.security.CustomerUserDetails;
import com.project.limiter.service.LoadShedService;
import com.project.limiter.service.TrialRateLimitService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@Slf4j
@RestController
@io.swagger.v3.oas.annotations.tags.Tag(name = "Decisions")
@RequestMapping("/v1/trial")
@RequiredArgsConstructor
public class TrialRateLimitController {

    private final TrialRateLimitService trialRateLimitService;
    private final LoadShedService loadShedService;

    @PostMapping("/check")
    public ResponseEntity<RateLimitCheckResponse> checkTrialRateLimit(
            @RequestHeader(value = "X-API-Key", required = false) String rawApiKey,
            @AuthenticationPrincipal CustomerUserDetails principal,
            @Valid @RequestBody TrialCheckRequest request,
            HttpServletRequest servletRequest) {

        Customer customer = (principal != null) ? principal.getCustomer() : null;
        // Anonymous trial calls are shed with guests; signed-in console users only at the last level (A8)
        loadShedService.guardGuest(customer != null);
        DecisionTrace trace = (DecisionTrace) servletRequest.getAttribute(DecisionTrace.REQUEST_ATTRIBUTE);
        TrialRateLimitDecision decision = trialRateLimitService.checkTrialRateLimit(customer, rawApiKey, request, trace);

        log.info("Trial rate limit check on endpoint '{}' (policyId='{}', user {}, client {}, customerId='{}') -> allowed={}, remaining={}/{}",
                request.getEndpoint(), request.getPolicyId(), LogSanitizer.pseudonymize(request.getUserId()),
                LogSanitizer.pseudonymize(request.getClientIp()),
                customer != null ? customer.getId() : "anonymous",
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
        if (decision.getCustomerId() != null) {
            headers.set("X-RateLimit-Customer-Id", decision.getCustomerId());
        }
        headers.set("X-RateLimit-Trial", "true");

        HttpStatus status = decision.isAllowed() ? HttpStatus.OK : HttpStatus.TOO_MANY_REQUESTS;
        return ResponseEntity.status(status).headers(headers).body(decision.getResponseBody());
    }
}
