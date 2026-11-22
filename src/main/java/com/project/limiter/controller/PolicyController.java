package com.project.limiter.controller;

import com.project.limiter.dto.request.UpdatePolicyRequest;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.dto.response.PolicyResponse;
import com.project.limiter.model.enums.AlgorithmType;
import com.project.limiter.model.enums.PolicyStatus;
import com.project.limiter.security.CustomerUserDetails;
import com.project.limiter.service.PolicyService;
import com.project.limiter.utils.PageableUtil;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Pageable;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@Slf4j
@RestController
@io.swagger.v3.oas.annotations.tags.Tag(name = "Policies", description = "Rate-limit policies. MANAGE-scoped API keys may create, read and update (not delete).")
@RequestMapping("/policies")
@RequiredArgsConstructor
public class PolicyController {

    private final PolicyService policyService;

    @GetMapping
    public ResponseEntity<PageResponse<PolicyResponse>> getPolicies(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) PolicyStatus status,
            @RequestParam(required = false) AlgorithmType algorithmType,
            @RequestParam(required = false) String endpoint,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "5") int size,
            @RequestParam(defaultValue = "createdAt,desc") String sort) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to get policies for customerId: {} (projectId: {}, status: {}, algo: {}, endpoint: {}, page: {}, size: {}, sort: {})",
                customerId, projectId, status, algorithmType, endpoint, page, size, sort);
        Pageable pageable = PageableUtil.createPageable(page, size, sort, "createdAt");
        return ResponseEntity.ok(policyService.getPolicies(customerId, projectId, status, algorithmType, endpoint, pageable));
    }

    @GetMapping("/{policyId}")
    public ResponseEntity<PolicyResponse> getPolicyById(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID policyId) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to get policy by ID: {} for customerId: {}", policyId, customerId);
        return ResponseEntity.ok(policyService.getPolicyById(customerId, policyId));
    }

    @PutMapping("/{policyId}")
    public ResponseEntity<PolicyResponse> updatePolicy(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID policyId,
            @Valid @RequestBody UpdatePolicyRequest request) {
        UUID customerId = principal.getCustomer().getId();
        return ResponseEntity.ok(policyService.updatePolicy(customerId, policyId, request));
    }

    @PatchMapping("/{policyId}/status")
    public ResponseEntity<PolicyResponse> updatePolicyStatus(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID policyId,
            @RequestParam PolicyStatus status) {
        UUID customerId = principal.getCustomer().getId();
        return ResponseEntity.ok(policyService.updatePolicyStatus(customerId, policyId, status));
    }

    @DeleteMapping("/{policyId}")
    public ResponseEntity<Void> deletePolicy(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID policyId) {
        UUID customerId = principal.getCustomer().getId();
        policyService.deletePolicy(customerId, policyId);
        return ResponseEntity.noContent().build();
    }
}
