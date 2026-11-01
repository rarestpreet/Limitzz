package com.project.limiter.specification;

import com.project.limiter.model.Project;
import com.project.limiter.model.enums.ProjectStatus;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.jpa.domain.Specification;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

public final class ProjectSpecification {

    private ProjectSpecification() {
    }

    public static Specification<Project> build(UUID customerId, ProjectStatus status, String name) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            // Enforce tenant scoping: strictly match authenticated customer ID
            predicates.add(cb.equal(root.get("customer").get("id"), customerId));

            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }

            if (name != null && !name.isBlank()) {
                String searchPattern = "%" + name.toLowerCase().trim() + "%";
                predicates.add(cb.like(cb.lower(root.get("name")), searchPattern));
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };
    }
}
