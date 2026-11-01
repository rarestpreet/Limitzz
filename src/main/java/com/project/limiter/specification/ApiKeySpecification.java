package com.project.limiter.specification;

import com.project.limiter.model.ApiKey;
import com.project.limiter.model.enums.ApiKeyStatus;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.jpa.domain.Specification;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

public final class ApiKeySpecification {

    private ApiKeySpecification() {
    }

    public static Specification<ApiKey> build(UUID customerId, ApiKeyStatus status, String search) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            // Enforce tenant scoping: key must belong to authenticated customer
            predicates.add(cb.equal(root.get("customer").get("id"), customerId));

            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            } else {
                // By default, exclude TERMINATED (revoked) keys from standard listing
                predicates.add(cb.notEqual(root.get("status"), ApiKeyStatus.TERMINATED));
            }

            if (search != null && !search.isBlank()) {
                String searchPattern = "%" + search.toLowerCase().trim() + "%";
                Predicate nameMatch = cb.like(cb.lower(root.get("name")), searchPattern);
                Predicate prefixMatch = cb.like(cb.lower(root.get("prefix")), searchPattern);
                predicates.add(cb.or(nameMatch, prefixMatch));
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };
    }
}
