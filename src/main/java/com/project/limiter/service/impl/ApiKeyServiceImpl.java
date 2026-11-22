package com.project.limiter.service.impl;

import com.project.limiter.algorithm.RedisScriptRunner;
import com.project.limiter.algorithm.ScriptCall;
import com.project.limiter.config.RateLimiterLimitsProperties;
import com.project.limiter.dto.request.CreateApiKeyRequest;
import com.project.limiter.dto.request.UpdateApiKeyRequest;
import com.project.limiter.dto.response.ApiKeyCreatedResponse;
import com.project.limiter.dto.response.ApiKeyResponse;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.exception.QuotaExceededException;
import com.project.limiter.exception.ResourceNotFoundException;
import com.project.limiter.model.ApiKey;
import com.project.limiter.model.Customer;
import com.project.limiter.model.enums.ApiKeyStatus;
import com.project.limiter.model.enums.ReasonCode;
import com.project.limiter.repository.ApiKeyRepository;
import com.project.limiter.repository.CustomerRepository;
import com.project.limiter.cache.ApiKeyCacheService;
import com.project.limiter.service.ApiKeyService;
import com.project.limiter.service.ApiKeyUsageTracker;
import com.project.limiter.specification.ApiKeySpecification;
import com.project.limiter.utils.EntityMapper;
import com.project.limiter.utils.HashUtil;
import com.project.limiter.utils.IpAddressMatcherUtil;
import com.project.limiter.utils.LogThrottle;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class ApiKeyServiceImpl implements ApiKeyService {

    private final ApiKeyRepository apiKeyRepository;
    private final CustomerRepository customerRepository;
    private final RateLimiterLimitsProperties limitsProperties;
    private final ApiKeyCacheService apiKeyCacheService;
    private final RedisScriptRunner scriptRunner;
    private final RedisScript<List> apiKeyQuotaScript;

    // Status values returned by scripts/api_key_quota.lua
    private static final long QUOTA_LIFETIME_EXHAUSTED = 1L;
    private static final long QUOTA_DAILY_EXHAUSTED = 2L;
    // One warning per key per minute while a quota stays exhausted
    private static final long QUOTA_LOG_INTERVAL_MS = 60_000L;

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    @Override
    @Transactional
    public ApiKeyCreatedResponse createApiKey(UUID customerId, CreateApiKeyRequest request) {
        log.info("Creating API key '{}' for customerId: {}", request.getName(), customerId);

        Customer customer = customerRepository.findById(customerId)
                .orElseThrow(() -> new ResourceNotFoundException("Customer not found with ID: " + customerId));

        int maxActive = limitsProperties.getApiKey().getMaxActivePerCustomer();
        long activeKeyCount = apiKeyRepository.countByCustomerIdAndStatus(customerId, ApiKeyStatus.ACTIVE);
        if (activeKeyCount >= maxActive) {
            throw new QuotaExceededException("Your plan allows " + maxActive + " active API keys. Deactivate or revoke one before creating another.");
        }

        // Format: limitzz_<shortCustomerIdHex><dateHex><randomHex>_<secretEntropy>
        String customerShortHex = customerId.toString().replace("-", "").substring(0, 8);
        String timestampHex = Long.toHexString(Instant.now().getEpochSecond());

        byte[] prefixRandomBytes = new byte[3];
        SECURE_RANDOM.nextBytes(prefixRandomBytes);
        String prefixEntropy = HexFormat.of().formatHex(prefixRandomBytes);

        String publicPrefix = "limitzz_" + customerShortHex + timestampHex + prefixEntropy;

        byte[] randomBytes = new byte[20];
        SECURE_RANDOM.nextBytes(randomBytes);
        String secretEntropy = HexFormat.of().formatHex(randomBytes);

        String rawApiKey = publicPrefix + "_" + secretEntropy;
        String keyHash = HashUtil.hashSha256(rawApiKey);

        if (request.getExpiresAt() != null && request.getExpiresAt().isBefore(Instant.now())) {
            throw new IllegalArgumentException("API key expiration timestamp must be in the future");
        }

        if (request.getAllowedIps() != null && !request.getAllowedIps().isBlank()) {
            IpAddressMatcherUtil.validateAllowedIps(request.getAllowedIps());
        }

        ApiKey apiKey = ApiKey.builder()
                .customer(customer)
                .name(request.getName())
                .prefix(publicPrefix)
                .keyHash(keyHash)
                .status(ApiKeyStatus.ACTIVE)
                .expiresAt(request.getExpiresAt())
                .allowedIps(request.getAllowedIps())
                .scopes(ApiKey.formatScopes(request.getScopes()))
                .usage(0L)
                .build();

        ApiKey saved = apiKeyRepository.save(apiKey);

        return ApiKeyCreatedResponse.builder()
                .id(saved.getId())
                .name(saved.getName())
                .rawKey(rawApiKey)
                .prefix(publicPrefix)
                .expiresAt(saved.getExpiresAt())
                .allowedIps(saved.getAllowedIps())
                .scopes(saved.getScopeSet())
                .build();
    }

    @Override
    @Transactional(readOnly = true)
    public PageResponse<ApiKeyResponse> getApiKeys(UUID customerId, ApiKeyStatus status, String search, Pageable pageable) {
        log.info("Fetching paged API keys for customerId: {} (page: {}, size: {}, sort: {})",
                customerId, pageable.getPageNumber(), pageable.getPageSize(), pageable.getSort());
        Specification<ApiKey> spec = ApiKeySpecification.build(customerId, status, search);
        Page<ApiKeyResponse> page = apiKeyRepository.findAll(spec, pageable)
                .map(EntityMapper::toApiKeyResponse);
        return PageResponse.from(page);
    }

    @Override
    @Transactional(readOnly = true)
    public ApiKeyResponse getApiKeyById(UUID customerId, UUID keyId) {
        log.info("Fetching API key ID: {} for customerId: {}", keyId, customerId);
        ApiKey apiKey = apiKeyCacheService.getById(keyId)
                .filter(k -> k.getCustomer() != null && customerId.equals(k.getCustomer().getId()))
                .orElseGet(() -> {
                    ApiKey dbKey = apiKeyRepository.findByIdAndCustomerId(keyId, customerId)
                            .orElseThrow(() -> new ResourceNotFoundException("API key not found with ID: " + keyId));
                    apiKeyCacheService.put(dbKey);
                    return dbKey;
                });
        return EntityMapper.toApiKeyResponse(apiKey);
    }

    @Override
    @Transactional
    public ApiKeyResponse updateApiKey(UUID customerId, UUID keyId, UpdateApiKeyRequest request) {
        log.info("Updating API key ID: {} for customerId: {}", keyId, customerId);
        ApiKey apiKey = apiKeyRepository.findByIdAndCustomerId(keyId, customerId)
                .orElseThrow(() -> new ResourceNotFoundException("API key not found with ID: " + keyId));

        if (apiKey.getStatus() == ApiKeyStatus.TERMINATED) {
            throw new IllegalArgumentException("Cannot update a revoked (TERMINATED) API key");
        }

        if (request.getAllowedIps() != null && !request.getAllowedIps().isBlank()) {
            IpAddressMatcherUtil.validateAllowedIps(request.getAllowedIps());
            apiKey.setAllowedIps(request.getAllowedIps().trim());
        } else {
            apiKey.setAllowedIps(null);
        }

        apiKey.setName(request.getName().trim());
        if (request.getScopes() != null) {
            apiKey.setScopes(ApiKey.formatScopes(request.getScopes()));
        }
        apiKey.markUpdatedAt();
        ApiKey saved = apiKeyRepository.save(apiKey);

        apiKeyCacheService.evictById(keyId);
        if (saved.getStatus() == ApiKeyStatus.ACTIVE) {
            apiKeyCacheService.put(saved);
        }
        return EntityMapper.toApiKeyResponse(saved);
    }

    @Override
    @Transactional
    public ApiKeyResponse updateApiKeyStatus(UUID customerId, UUID keyId, ApiKeyStatus status) {
        log.info("Updating status of API key ID: {} to {} for customerId: {}", keyId, status, customerId);
        ApiKey apiKey = apiKeyRepository.findByIdAndCustomerId(keyId, customerId)
                .orElseThrow(() -> new ResourceNotFoundException("API key not found with ID: " + keyId));

        if (status == ApiKeyStatus.ACTIVE) {
            if (apiKey.getExpiresAt() != null && apiKey.getExpiresAt().isBefore(Instant.now())) {
                throw new IllegalArgumentException("Cannot activate an expired API key. Key expired at: " + apiKey.getExpiresAt());
            }
            if (apiKey.getStatus() != ApiKeyStatus.ACTIVE) {
                int maxActive = limitsProperties.getApiKey().getMaxActivePerCustomer();
                long activeKeyCount = apiKeyRepository.countByCustomerIdAndStatus(customerId, ApiKeyStatus.ACTIVE);
                if (activeKeyCount >= maxActive) {
                    throw new QuotaExceededException("Your plan allows " + maxActive + " active API keys. Deactivate another key before activating this one.");
                }
            }
        }

        apiKey.setStatus(status);
        apiKey.markUpdatedAt();
        ApiKey saved = apiKeyRepository.save(apiKey);
        apiKeyCacheService.evictById(keyId);
        if (saved.getStatus() == ApiKeyStatus.ACTIVE) {
            apiKeyCacheService.put(saved);
        }
        return EntityMapper.toApiKeyResponse(saved);
    }

    @Override
    @Transactional
    public void revokeApiKey(UUID customerId, UUID keyId) {
        log.info("Revoking and marking TERMINATED API key ID: {} for customerId: {}", keyId, customerId);
        ApiKey apiKey = apiKeyRepository.findByIdAndCustomerId(keyId, customerId)
                .orElseThrow(() -> new ResourceNotFoundException("API key not found with ID: " + keyId));

        apiKey.setStatus(ApiKeyStatus.TERMINATED);
        apiKey.markUpdatedAt();
        apiKeyRepository.save(apiKey);
        apiKeyCacheService.evictById(keyId);
    }

    @Override
    @Transactional(readOnly = true)
    public ApiKey validateApiKey(String rawApiKey) {
        ApiKey apiKey = authenticateApiKey(rawApiKey);
        if (apiKey == null) {
            return null;
        }
        enforceQuota(apiKey, scriptRunner.execute(prepareQuotaCheck(apiKey)));
        return apiKey;
    }

    @Override
    // SUPPORTS, not a new transaction: a cached key must not need a database connection (E3: PostgreSQL down);
    // a cache miss reads through the repository in its own short read
    @Transactional(propagation = Propagation.SUPPORTS, readOnly = true)
    public ApiKey authenticateApiKey(String rawApiKey) {
        if (rawApiKey == null || rawApiKey.isBlank()) {
            return null;
        }

        // Expected format: <publicPrefix>_<secretEntropy>
        int underscoreIdx = rawApiKey.indexOf('_');
        if (underscoreIdx <= 0) {
            return null;
        }
        int secondUnderscoreIdx = rawApiKey.indexOf('_', underscoreIdx + 1);
        String prefix = (secondUnderscoreIdx > 0)
                ? rawApiKey.substring(0, secondUnderscoreIdx)
                : rawApiKey.substring(0, underscoreIdx);

        if (apiKeyCacheService.isNegative(prefix)) {
            return null;
        }

        ApiKey apiKey = apiKeyCacheService.getByPrefix(prefix)
                .orElseGet(() -> {
                    ApiKey dbKey = apiKeyRepository.findByPrefix(prefix).orElse(null);
                    if (dbKey != null) {
                        apiKeyCacheService.put(dbKey);
                    } else {
                        apiKeyCacheService.putNegative(prefix);
                    }
                    return dbKey;
                });

        if (apiKey == null || apiKey.getStatus() != ApiKeyStatus.ACTIVE) {
            return null;
        }

        if (apiKey.getExpiresAt() != null && apiKey.getExpiresAt().isBefore(Instant.now())) {
            apiKeyCacheService.evictById(apiKey.getId());
            apiKeyCacheService.evictByPrefix(prefix);
            return null;
        }

        String computedHash = HashUtil.hashSha256(rawApiKey);
        byte[] expectedHashBytes = apiKey.getKeyHash().getBytes(StandardCharsets.UTF_8);
        byte[] actualHashBytes = computedHash.getBytes(StandardCharsets.UTF_8);

        if (!MessageDigest.isEqual(expectedHashBytes, actualHashBytes)) {
            return null;
        }
        return apiKey;
    }

    @Override
    public ScriptCall prepareQuotaCheck(ApiKey apiKey) {
        String today = LocalDate.now(ZoneOffset.UTC).toString();
        String dailyKey = "quota:key:daily:" + apiKey.getPrefix() + ":" + today;
        return new ScriptCall(
                apiKeyQuotaScript,
                List.of(ApiKeyUsageTracker.BUFFER_KEY, ApiKeyUsageTracker.LAST_USED_KEY, dailyKey),
                List.of(
                        apiKey.getId().toString(),
                        String.valueOf(apiKey.getUsage()),
                        String.valueOf(limitsProperties.getApiKey().getLifetimeQuota()),
                        String.valueOf(limitsProperties.getApiKey().getDailyQuota()),
                        String.valueOf(Duration.ofDays(1).getSeconds()),
                        String.valueOf(System.currentTimeMillis())));
    }

    @Override
    public void enforceQuota(ApiKey apiKey, Object quotaScriptResult) {
        if (!(quotaScriptResult instanceof List<?> values) || values.size() < 3) {
            throw new IllegalStateException("Unexpected response from API key quota Redis script");
        }
        long status = ((Number) values.get(0)).longValue();
        if (status == QUOTA_LIFETIME_EXHAUSTED) {
            long lifetimeQuota = limitsProperties.getApiKey().getLifetimeQuota();
            if (LogThrottle.shouldLog("quota-lifetime:" + apiKey.getPrefix(), QUOTA_LOG_INTERVAL_MS)) {
                log.warn("Free tier quota exceeded: API key '{}' reached lifetime limit of {} requests", apiKey.getPrefix(), lifetimeQuota);
            }
            throw new QuotaExceededException(
                    "API key lifetime quota of " + lifetimeQuota + " checks used up. Create a new key or contact support.",
                    null, ReasonCode.QUOTA_LIFETIME_EXCEEDED);
        }
        if (status == QUOTA_DAILY_EXHAUSTED) {
            long dailyQuota = limitsProperties.getApiKey().getDailyQuota();
            if (LogThrottle.shouldLog("quota-daily:" + apiKey.getPrefix(), QUOTA_LOG_INTERVAL_MS)) {
                log.warn("Free tier daily quota exceeded: API key '{}' reached daily limit of {} requests", apiKey.getPrefix(), dailyQuota);
            }
            long secondsUntilReset = Duration.between(
                    ZonedDateTime.now(ZoneOffset.UTC),
                    LocalDate.now(ZoneOffset.UTC).plusDays(1).atStartOfDay(ZoneOffset.UTC)).getSeconds();
            throw new QuotaExceededException(
                    "API key daily quota of " + dailyQuota + " checks used up. Resets at 00:00 UTC.",
                    Math.max(1, secondsUntilReset), ReasonCode.QUOTA_DAILY_EXCEEDED);
        }
    }
}
