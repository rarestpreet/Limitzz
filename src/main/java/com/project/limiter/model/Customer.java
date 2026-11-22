package com.project.limiter.model;

import com.project.limiter.model.enums.CustomerAccountStatus;
import com.project.limiter.model.protection.TenantProtection;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "customers", indexes = {
        @Index(name = "idx_customers_reg_fingerprint", columnList = "registration_fingerprint")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
public class Customer extends BaseModel {

    @Column(name = "name", nullable = false, length = 150)
    private String name;

    @Column(name = "email", nullable = false, unique = true, length = 255)
    private String email;

    @Column(name = "password", nullable = false, length = 255)
    private String password;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 30)
    private CustomerAccountStatus status;

    @Column(name = "registration_fingerprint", length = 255)
    private String registrationFingerprint;

    /** Canonical email (lower case, no "+tag", Gmail without dots) used to detect alias sign-ups. */
    @Column(name = "normalized_email", length = 255)
    private String normalizedEmail;

    /** Optional tenant-wide signal modes; null means global defaults apply. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "protection", columnDefinition = "jsonb")
    private TenantProtection protection;

    @OneToMany(mappedBy = "customer", fetch = FetchType.LAZY)
    @Builder.Default
    private List<Project> projects = new ArrayList<>();

    @OneToMany(mappedBy = "customer", fetch = FetchType.LAZY)
    @Builder.Default
    private List<ApiKey> apiKeys = new ArrayList<>();
}

