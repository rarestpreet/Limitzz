package com.project.limiter.repository;

import com.project.limiter.model.ApiKey;
import com.project.limiter.model.enums.ApiKeyStatus;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface ApiKeyRepository extends JpaRepository<ApiKey, UUID>, JpaSpecificationExecutor<ApiKey> {

    @EntityGraph(attributePaths = {"customer"})
    Optional<ApiKey> findById(UUID id);

    List<ApiKey> findByCustomerId(UUID customerId);

    List<ApiKey> findByCustomerIdAndStatusNot(UUID customerId, ApiKeyStatus status);

    @EntityGraph(attributePaths = {"customer"})
    Optional<ApiKey> findByIdAndCustomerId(UUID id, UUID customerId);

    @EntityGraph(attributePaths = {"customer"})
    Optional<ApiKey> findByPrefix(String prefix);

    Optional<ApiKey> findByKeyHash(String keyHash);

    long countByCustomerIdAndStatus(UUID customerId, ApiKeyStatus status);

    @EntityGraph(attributePaths = {"customer"})
    List<ApiKey> findByStatusAndExpiresAtBefore(ApiKeyStatus status, Instant now);
}
