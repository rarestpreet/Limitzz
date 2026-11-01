package com.project.limiter.service;

import com.project.limiter.dto.request.CreatePolicyRequest;
import com.project.limiter.dto.request.UpdatePolicyRequest;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.dto.response.PolicyResponse;
import com.project.limiter.model.enums.AlgorithmType;
import com.project.limiter.model.enums.PolicyStatus;
import org.springframework.data.domain.Pageable;

import java.util.UUID;

public interface PolicyService {

    PolicyResponse createPolicy(UUID customerId, UUID projectId, CreatePolicyRequest request);

    PageResponse<PolicyResponse> getPolicies(UUID customerId, UUID projectId, PolicyStatus status, AlgorithmType algorithmType, String endpoint, Pageable pageable);

    PolicyResponse getPolicyById(UUID customerId, UUID policyId);

    PolicyResponse updatePolicy(UUID customerId, UUID policyId, UpdatePolicyRequest request);

    PolicyResponse updatePolicyStatus(UUID customerId, UUID policyId, PolicyStatus status);

    void deletePolicy(UUID customerId, UUID policyId);
}
