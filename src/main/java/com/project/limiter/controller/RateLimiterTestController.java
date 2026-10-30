package com.project.limiter.controller;

import com.project.limiter.dto.request.RateLimitTestRequest;
import com.project.limiter.dto.response.Decision;
import com.project.limiter.dto.response.PolicyResponse;
import com.project.limiter.service.RateLimiterTestService;
import com.project.limiter.utils.ClientIpUtil;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@Slf4j
@RestController
@RequestMapping("/test/rate-limit")
@RequiredArgsConstructor
public class RateLimiterTestController {

    private final RateLimiterTestService rateLimiterTestService;

    @GetMapping("/policies")
    public ResponseEntity<List<PolicyResponse>> getDemoPolicies() {
        return ResponseEntity.ok(rateLimiterTestService.getDemoPolicies());
    }

    @PostMapping("/check")
    public ResponseEntity<Decision> checkRateLimit(
            @Valid @RequestBody RateLimitTestRequest request,
            HttpServletRequest servletRequest) {

        String clientIp = ClientIpUtil.extractClientIp(servletRequest);
        String guestId = servletRequest.getHeader("X-Guest-ID");
        Decision decision = rateLimiterTestService.checkFreeRateLimit(request, clientIp, guestId);

        log.info("Demo rate limit check on endpoint '{}' (policyId='{}', userId='{}', clientIp='{}', guestId='{}') -> allowed={}, remaining={}",
                request.getEndpoint(), request.getPolicyId(), request.getUserId(), clientIp, guestId,
                decision.isAllowed(), decision.getRemaining());

        return ResponseEntity.ok(decision);
    }
}
