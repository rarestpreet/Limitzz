package com.project.limiter.controller;

import com.project.limiter.dto.request.CreateOverrideRequest;
import com.project.limiter.dto.response.OverrideResponse;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.security.CustomerUserDetails;
import com.project.limiter.service.TrafficOverrideService;
import com.project.limiter.utils.PageableUtil;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/**
 * Allow / deny overrides for the authenticated tenant, applied to /v1/check before any detector.
 */
@Slf4j
@RestController
@io.swagger.v3.oas.annotations.tags.Tag(name = "Overrides", description = "Console session only.")
@RequestMapping("/overrides")
@RequiredArgsConstructor
public class TrafficOverrideController {

    private final TrafficOverrideService trafficOverrideService;

    @PostMapping
    public ResponseEntity<OverrideResponse> createOverride(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @Valid @RequestBody CreateOverrideRequest request) {
        log.info("Request to create {} override on {} for customerId: {}", request.getType(), request.getDimension(),
                principal.getCustomer().getId());
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(trafficOverrideService.create(principal.getCustomer().getId(), principal.getUsername(), request));
    }

    @GetMapping
    public ResponseEntity<PageResponse<OverrideResponse>> getOverrides(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @RequestParam(defaultValue = "false") boolean includeInactive,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "createdAt,desc") String sort) {
        Pageable pageable = PageableUtil.createPageable(page, size, sort, "createdAt");
        return ResponseEntity.ok(trafficOverrideService.list(principal.getCustomer().getId(), includeInactive, pageable));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<OverrideResponse> revokeOverride(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID id) {
        log.info("Request to revoke override {} for customerId: {}", id, principal.getCustomer().getId());
        return ResponseEntity.ok(trafficOverrideService.revoke(principal.getCustomer().getId(), id, principal.getUsername()));
    }
}
