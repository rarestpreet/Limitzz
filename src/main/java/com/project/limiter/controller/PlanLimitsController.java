package com.project.limiter.controller;

import com.project.limiter.dto.response.PlanLimitsResponse;
import com.project.limiter.service.PlanLimitsService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Public, read-only plan limits so the console and docs show the values the backend enforces.
 */
@Slf4j
@RestController
@io.swagger.v3.oas.annotations.tags.Tag(name = "Plan limits", description = "Public.")
@RequestMapping("/limits")
@RequiredArgsConstructor
public class PlanLimitsController {

    private final PlanLimitsService planLimitsService;

    @GetMapping
    public ResponseEntity<PlanLimitsResponse> getPlanLimits() {
        log.debug("Request to get plan limits");
        return ResponseEntity.ok(planLimitsService.getPlanLimits());
    }
}
