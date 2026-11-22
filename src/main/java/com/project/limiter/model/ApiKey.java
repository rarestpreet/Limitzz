package com.project.limiter.model;

import com.project.limiter.model.enums.ApiKeyStatus;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.annotations.SQLRestriction;

import java.time.Instant;

@Entity
@Table(name = "api_keys")
@SQLRestriction("status <> 'TERMINATED'")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
public class ApiKey extends BaseModel {

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "customer_id", nullable = false)
    private Customer customer;

    @Column(name = "name", nullable = false, length = 100)
    private String name;

    @Column(name = "prefix", nullable = false, unique = true, length = 64)
    private String prefix;

    @Column(name = "key_hash", nullable = false, unique = true, length = 255)
    private String keyHash;

    @Column(name = "usage", nullable = false)
    @Builder.Default
    private Long usage = 0L;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 30)
    private ApiKeyStatus status;

    @Column(name = "expires_at")
    private Instant expiresAt;

    @Column(name = "allowed_ips", length = 500)
    private String allowedIps;

    @Column(name = "last_used_at")
    private Instant lastUsedAt;

    /** Comma-separated ApiKeyScope names; CHECK for every key, MANAGE only when granted. */
    @Builder.Default
    @Column(name = "scopes", nullable = false, length = 64)
    private String scopes = "CHECK";

    public java.util.Set<com.project.limiter.model.enums.ApiKeyScope> getScopeSet() {
        java.util.Set<com.project.limiter.model.enums.ApiKeyScope> set =
                java.util.EnumSet.noneOf(com.project.limiter.model.enums.ApiKeyScope.class);
        if (scopes != null) {
            for (String part : scopes.split(",")) {
                if (!part.isBlank()) {
                    set.add(com.project.limiter.model.enums.ApiKeyScope.valueOf(part.trim()));
                }
            }
        }
        set.add(com.project.limiter.model.enums.ApiKeyScope.CHECK);
        return set;
    }

    public boolean hasScope(com.project.limiter.model.enums.ApiKeyScope scope) {
        return getScopeSet().contains(scope);
    }

    public static String formatScopes(java.util.Collection<com.project.limiter.model.enums.ApiKeyScope> requested) {
        java.util.Set<com.project.limiter.model.enums.ApiKeyScope> set =
                java.util.EnumSet.of(com.project.limiter.model.enums.ApiKeyScope.CHECK);
        if (requested != null) {
            set.addAll(requested);
        }
        return String.join(",", set.stream().map(Enum::name).toList());
    }
}


