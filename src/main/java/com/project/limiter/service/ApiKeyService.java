package com.project.limiter.service;

import com.project.limiter.dto.request.CreateApiKeyRequest;
import com.project.limiter.dto.request.UpdateApiKeyRequest;
import com.project.limiter.dto.response.ApiKeyCreatedResponse;
import com.project.limiter.dto.response.ApiKeyResponse;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.model.ApiKey;
import com.project.limiter.model.enums.ApiKeyStatus;
import org.springframework.data.domain.Pageable;

import java.util.UUID;

public interface ApiKeyService {

    ApiKeyCreatedResponse createApiKey(UUID customerId, CreateApiKeyRequest request);

    PageResponse<ApiKeyResponse> getApiKeys(UUID customerId, ApiKeyStatus status, String search, Pageable pageable);

    ApiKeyResponse getApiKeyById(UUID customerId, UUID keyId);

    ApiKeyResponse updateApiKey(UUID customerId, UUID keyId, UpdateApiKeyRequest request);

    ApiKeyResponse updateApiKeyStatus(UUID customerId, UUID keyId, ApiKeyStatus status);

    void revokeApiKey(UUID customerId, UUID keyId);

    ApiKey validateApiKey(String rawApiKey);
}
