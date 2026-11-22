package com.project.limiter.repository;

import com.project.limiter.model.Policy;
import com.project.limiter.model.enums.PolicyStatus;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface PolicyRepository extends JpaRepository<Policy, UUID>, JpaSpecificationExecutor<Policy> {

    @EntityGraph(attributePaths = {"project", "project.customer"})
    Optional<Policy> findById(UUID id);

    @EntityGraph(attributePaths = {"project", "project.customer"})
    Optional<Policy> findByProjectIdAndEndpoint(UUID projectId, String endpoint);

    @EntityGraph(attributePaths = {"project", "project.customer"})
    List<Policy> findByProjectId(UUID projectId);

    // Ownership check: policy must belong to a project owned by this customer
    @EntityGraph(attributePaths = {"project", "project.customer"})
    Optional<Policy> findByIdAndProjectCustomerId(UUID policyId, UUID customerId);

    boolean existsByProjectIdAndName(UUID projectId, String name);

    boolean existsByProjectIdAndNameAndIdNot(UUID projectId, String name, UUID id);

    boolean existsByProjectIdAndEndpoint(UUID projectId, String endpoint);

    long countByProjectCustomerIdAndStatusNot(UUID customerId, PolicyStatus status);

    boolean existsByProjectCustomerIdAndEndpoint(UUID customerId, String endpoint);

    boolean existsByProjectIdAndEndpointAndIdNot(UUID projectId, String endpoint, UUID id);

    @EntityGraph(attributePaths = {"project", "project.customer"})
    Optional<Policy> findByProjectIdAndEndpointAndStatus(UUID projectId, String endpoint, PolicyStatus status);

    @EntityGraph(attributePaths = {"project", "project.customer"})
    List<Policy> findByProjectCustomerIdAndEndpointAndStatus(UUID customerId, String endpoint, PolicyStatus status);
}

