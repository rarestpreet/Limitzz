package com.project.limiter.model;

import com.project.limiter.model.enums.OverrideDimension;
import com.project.limiter.model.enums.OverrideType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import lombok.experimental.SuperBuilder;

import java.time.Instant;
import java.util.UUID;

/**
 * Operator allow / deny rule for one tenant (I4). Never deleted: revocation is recorded for the audit trail.
 */
@Entity
@Table(name = "traffic_overrides")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
public class TrafficOverride extends BaseModel {

    @Column(name = "customer_id", nullable = false)
    private UUID customerId;

    @Enumerated(EnumType.STRING)
    @Column(name = "type", nullable = false, length = 10)
    private OverrideType type;

    @Enumerated(EnumType.STRING)
    @Column(name = "dimension", nullable = false, length = 20)
    private OverrideDimension dimension;

    @Column(name = "value", nullable = false, length = 255)
    private String value;

    @Column(name = "reason", length = 500)
    private String reason;

    @Column(name = "expires_at")
    private Instant expiresAt;

    @Column(name = "created_by", nullable = false, length = 255)
    private String createdBy;

    @Column(name = "revoked_at")
    private Instant revokedAt;

    @Column(name = "revoked_by", length = 255)
    private String revokedBy;

    /** In force now: not revoked and not expired. */
    public boolean isActiveAt(Instant now) {
        return revokedAt == null && (expiresAt == null || expiresAt.isAfter(now));
    }
}
