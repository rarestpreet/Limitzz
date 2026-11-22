package com.project.limiter.controller;

import com.project.limiter.dto.request.RateLimitTestRequest;
import com.project.limiter.dto.response.Decision;
import com.project.limiter.dto.response.GuestCheckResult;
import com.project.limiter.model.identity.GuestIdentity;
import com.project.limiter.model.identity.RequestTraits;
import com.project.limiter.security.GuestTokenSupport;
import com.project.limiter.service.GuestAbuseService;
import com.project.limiter.service.LoadShedService;
import com.project.limiter.service.GuestIdentityService;
import com.project.limiter.dto.response.PolicyResponse;
import com.project.limiter.service.RateLimiterTestService;
import com.project.limiter.utils.ClientIpUtil;
import com.project.limiter.utils.LogSanitizer;
import com.project.limiter.utils.RequestTraitsUtil;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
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
@io.swagger.v3.oas.annotations.tags.Tag(name = "Demo", description = "Public demo for the landing page.")
@RequestMapping("/test/rate-limit")
@RequiredArgsConstructor
public class RateLimiterTestController {

    /** Free demo checks left for this visitor (minimum of the guest and device budgets). */
    public static final String GUEST_QUOTA_HEADER = "X-Guest-Quota-Remaining";

    private final RateLimiterTestService rateLimiterTestService;
    private final GuestIdentityService guestIdentityService;
    private final GuestTokenSupport guestTokenSupport;
    private final GuestAbuseService guestAbuseService;
    private final LoadShedService loadShedService;

    @GetMapping("/policies")
    public ResponseEntity<List<PolicyResponse>> getDemoPolicies(HttpServletRequest servletRequest,
                                                                HttpServletResponse servletResponse) {
        // First contact on the landing page: issue the signed guest token early
        RequestTraits traits = RequestTraitsUtil.extract(servletRequest);
        GuestIdentity guest = resolveGuest(servletRequest, traits);
        guestTokenSupport.write(servletResponse, guest);
        guestAbuseService.assess(guest, traits);
        return ResponseEntity.ok(rateLimiterTestService.getDemoPolicies());
    }

    @PostMapping("/check")
    public ResponseEntity<Decision> checkRateLimit(
            @Valid @RequestBody RateLimitTestRequest request,
            HttpServletRequest servletRequest,
            HttpServletResponse servletResponse) {

        // Guests are shed first when the platform is overloaded (A8)
        loadShedService.guardGuest(false);
        String clientIp = ClientIpUtil.extractClientIp(servletRequest);
        RequestTraits traits = RequestTraitsUtil.extract(servletRequest);
        GuestIdentity guest = resolveGuest(servletRequest, traits);
        // Written before the checks so a refused visitor still keeps (or receives) its token
        guestTokenSupport.write(servletResponse, guest);
        guestAbuseService.assess(guest, traits);
        GuestCheckResult result = rateLimiterTestService.checkFreeRateLimit(request, clientIp, guest);
        Decision decision = result.decision();

        log.debug("Demo rate limit check on endpoint '{}' (policyId='{}', user {}, guest {}) -> allowed={}, remaining={}",
                request.getEndpoint(), request.getPolicyId(), LogSanitizer.pseudonymize(request.getUserId()),
                LogSanitizer.pseudonymize(guest.guestId()), decision.isAllowed(), decision.getRemaining());

        ResponseEntity.BodyBuilder response = ResponseEntity.ok();
        if (result.guestQuotaRemaining() != null) {
            response.header(GUEST_QUOTA_HEADER, String.valueOf(result.guestQuotaRemaining()));
        }
        return response.body(decision);
    }

    private GuestIdentity resolveGuest(HttpServletRequest servletRequest, RequestTraits traits) {
        return guestIdentityService.resolve(
                traits,
                guestTokenSupport.readCookie(servletRequest),
                guestTokenSupport.readHeader(servletRequest));
    }
}
