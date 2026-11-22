package com.project.limiter.controller;

import com.project.limiter.dto.request.CreateApiKeyRequest;
import com.project.limiter.dto.request.UpdateApiKeyRequest;
import com.project.limiter.dto.response.ApiKeyCreatedResponse;
import com.project.limiter.dto.response.ApiKeyResponse;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.model.enums.ApiKeyStatus;
import com.project.limiter.security.CustomerUserDetails;
import com.project.limiter.service.ApiKeyService;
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
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@Slf4j
@RestController
@io.swagger.v3.oas.annotations.tags.Tag(name = "API keys", description = "Console session only.")
@RequestMapping("/api-keys")
@RequiredArgsConstructor
public class ApiKeyController {

    private final ApiKeyService apiKeyService;

    @PostMapping
    public ResponseEntity<ApiKeyCreatedResponse> createApiKey(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @Valid @RequestBody CreateApiKeyRequest request) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to create API key: '{}' for customerId: {}", request.getName(), customerId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(apiKeyService.createApiKey(customerId, request));
    }

    @GetMapping
    public ResponseEntity<PageResponse<ApiKeyResponse>> getApiKeys(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @RequestParam(required = false) ApiKeyStatus status,
            @RequestParam(required = false) String search,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "5") int size,
            @RequestParam(defaultValue = "createdAt,desc") String sort) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to get API keys for customerId: {} (status: {}, search: {}, page: {}, size: {}, sort: {})",
                customerId, status, search, page, size, sort);
        Pageable pageable = PageableUtil.createPageable(page, size, sort, "createdAt");
        return ResponseEntity.ok(apiKeyService.getApiKeys(customerId, status, search, pageable));
    }

    @GetMapping("/{id}")
    public ResponseEntity<ApiKeyResponse> getApiKeyById(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID id) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to get API key by ID: {} for customerId: {}", id, customerId);
        return ResponseEntity.ok(apiKeyService.getApiKeyById(customerId, id));
    }

    @PutMapping("/{id}")
    public ResponseEntity<ApiKeyResponse> updateApiKey(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID id,
            @Valid @RequestBody UpdateApiKeyRequest request) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to update API key ID: {} for customerId: {}", id, customerId);
        return ResponseEntity.ok(apiKeyService.updateApiKey(customerId, id, request));
    }

    @PatchMapping("/{id}/status")
    public ResponseEntity<ApiKeyResponse> updateApiKeyStatus(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID id,
            @RequestParam ApiKeyStatus status) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to update API key status to '{}' for key ID: {}, customerId: {}", status, id, customerId);
        return ResponseEntity.ok(apiKeyService.updateApiKeyStatus(customerId, id, status));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> revokeApiKey(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID id) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to revoke API key ID: {} for customerId: {}", id, customerId);
        apiKeyService.revokeApiKey(customerId, id);
        return ResponseEntity.noContent().build();
    }
}
