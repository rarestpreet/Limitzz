package com.project.limiter.controller;

import com.project.limiter.dto.request.FeedbackRequest;
import com.project.limiter.dto.response.FeedbackResponse;
import com.project.limiter.service.FeedbackService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Outcome reports from the protected application (A4), authenticated with the tenant's API key. */
@RestController
@RequestMapping("/v1")
@io.swagger.v3.oas.annotations.tags.Tag(name = "Decisions")
@RequiredArgsConstructor
public class FeedbackController {

    private final FeedbackService feedbackService;

    @io.swagger.v3.oas.annotations.Operation(summary = "Report the outcome of an allowed request",
            description = "Links an outcome to a decision by decisionId (within 5 minutes, once). Feeds credential-stuffing "
                    + "and enumeration detection. Always 202; linked=false when the decision is unknown here.",
            security = @io.swagger.v3.oas.annotations.security.SecurityRequirement(name = com.project.limiter.config.OpenApiConfig.API_KEY))
    @PostMapping("/feedback")
    public ResponseEntity<FeedbackResponse> feedback(
            @RequestHeader(value = "X-API-Key", required = false) String rawApiKey,
            @Valid @RequestBody FeedbackRequest request) {
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(feedbackService.accept(rawApiKey, request));
    }
}
