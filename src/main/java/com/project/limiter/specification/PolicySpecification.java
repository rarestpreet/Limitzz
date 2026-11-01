package com.project.limiter.specification;

import com.project.limiter.model.Policy;
import com.project.limiter.model.enums.AlgorithmType;
import com.project.limiter.model.enums.PolicyStatus;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.jpa.domain.Specification;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

public final class PolicySpecification {

    private PolicySpecification() {
    }

    public static Specification<Policy> build(UUID customerId, UUID projectId, PolicyStatus status, AlgorithmType algorithmType, String endpoint) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            // Enforce tenant scoping: policy's project must belong to the authenticated customer
            predicates.add(cb.equal(root.get("project").get("customer").get("id"), customerId));

            if (projectId != null) {
                predicates.add(cb.equal(root.get("project").get("id"), projectId));
            }

            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }

            if (algorithmType != null) {
                predicates.add(cb.equal(root.get("algorithmType"), algorithmType));
            }

            if (endpoint != null && !endpoint.isBlank()) {
                String searchPattern = "%" + endpoint.toLowerCase().trim() + "%";
                predicates.add(cb.like(cb.lower(root.get("endpoint")), searchPattern));
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };
    }
}
