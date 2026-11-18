package com.project.limiter.service;

import com.project.limiter.algorithm.ScriptCall;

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

    /**
     * Authenticates the key and enforces its plan quotas in one step (one Redis round-trip).
     * Returns null for an unknown, inactive, expired or wrong key; throws QuotaExceededException when a quota is used up.
     */
    ApiKey validateApiKey(String rawApiKey);

    /** Authenticates the key only (no Redis access). Returns null for an unknown, inactive, expired or wrong key. */
    ApiKey authenticateApiKey(String rawApiKey);

    /** Prepares the quota bookkeeping script for an authenticated key, so it can be pipelined with other calls. */
    ScriptCall prepareQuotaCheck(ApiKey apiKey);

    /** Interprets the quota script result; throws QuotaExceededException (with its reason) when a quota is used up. */
    void enforceQuota(ApiKey apiKey, Object quotaScriptResult);
}
