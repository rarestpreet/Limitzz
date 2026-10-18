package com.project.limiter.controller;

import com.project.limiter.dto.request.UpdatePolicyRequest;
import com.project.limiter.dto.response.PolicyResponse;
import com.project.limiter.model.enums.PolicyStatus;
import com.project.limiter.security.CustomerUserDetails;
import com.project.limiter.service.PolicyService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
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

@RestController
@RequestMapping("/policies")
@RequiredArgsConstructor
public class PolicyController {

    private final PolicyService policyService;

    @GetMapping("/{policyId}")
    public ResponseEntity<PolicyResponse> getPolicyById(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID policyId) {
        UUID customerId = principal.getCustomer().getId();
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
