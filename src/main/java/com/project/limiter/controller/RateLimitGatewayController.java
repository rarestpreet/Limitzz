package com.project.limiter.controller;

import com.project.limiter.dto.request.RateLimitCheckRequest;
import com.project.limiter.dto.response.RateLimitCheckResponse;
import com.project.limiter.dto.response.RateLimitGatewayDecision;
import com.project.limiter.model.decision.DecisionTrace;
import com.project.limiter.service.RateLimitGatewayService;
import com.project.limiter.utils.ClientIpUtil;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import com.project.limiter.config.OpenApiConfig;
import com.project.limiter.dto.response.ExceptionResponseDTO;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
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
@Tag(name = "Decisions", description = "Rate-limit decisions for your API's requests")
@RequiredArgsConstructor
public class RateLimitGatewayController {

    private final RateLimitGatewayService rateLimitGatewayService;

    @Operation(summary = "Decide whether a request may proceed",
            description = "Applies the endpoint's policy to the caller. With createIfNotExist (MANAGE-scoped key, account "
                    + "setting autoCreatePolicies) a missing policy is created and the request is decided under it.",
            security = @SecurityRequirement(name = OpenApiConfig.API_KEY))
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Allowed (also fail-open outages and LOAD_SHED). Headers X-RateLimit-Limit, -Remaining, -Reset."),
            @ApiResponse(responseCode = "429", description = "Refused: rate limit, sensitive-route guard, override, ban, red zone, enumeration, fail-closed outage, or POLICY_CREATION_THROTTLED. Retry-After is set.",
                    content = @Content(schema = @Schema(implementation = RateLimitCheckResponse.class))),
            @ApiResponse(responseCode = "400", description = "Invalid body, ambiguous endpoint (POLICY_AMBIGUOUS), invalid template, or createIfNotExist switched off.",
                    content = @Content(schema = @Schema(implementation = ExceptionResponseDTO.class))),
            @ApiResponse(responseCode = "401", description = "Missing or invalid API key (API_KEY_MISSING, API_KEY_INVALID).",
                    content = @Content(schema = @Schema(implementation = ExceptionResponseDTO.class))),
            @ApiResponse(responseCode = "403", description = "Plan quota used up (error \"Quota Exceeded\"), calling server not allowed (CALLER_IP_NOT_ALLOWED), key lacks MANAGE for createIfNotExist (API_KEY_SCOPE), or policy cap reached (POLICY_LIMIT_REACHED).",
                    content = @Content(schema = @Schema(implementation = ExceptionResponseDTO.class))),
            @ApiResponse(responseCode = "404", description = "No active policy for the endpoint (POLICY_NOT_FOUND).",
                    content = @Content(schema = @Schema(implementation = ExceptionResponseDTO.class)))
    })
    @PostMapping("/check")
    public ResponseEntity<RateLimitCheckResponse> checkRateLimit(
            @RequestHeader(value = "X-API-Key", required = false) String rawApiKey,
            @Valid @RequestBody RateLimitCheckRequest request,
            HttpServletRequest servletRequest) {

        String callerIp = ClientIpUtil.extractClientIp(servletRequest);
        DecisionTrace trace = (DecisionTrace) servletRequest.getAttribute(DecisionTrace.REQUEST_ATTRIBUTE);
        RateLimitGatewayDecision decision = rateLimitGatewayService.checkRateLimit(rawApiKey, request, callerIp, trace);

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
        if (trace != null && trace.isTemplateIgnored()) {
            // createIfNotExist sent a template that differs from the existing policy, which was used unchanged
            headers.set("X-Limitzz-Policy-Template", "ignored");
        }

        HttpStatus status = decision.isAllowed() ? HttpStatus.OK : HttpStatus.TOO_MANY_REQUESTS;
        return ResponseEntity.status(status).headers(headers).body(decision.getResponseBody());
    }
}
