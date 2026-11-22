package com.project.limiter.repository;

import com.project.limiter.model.Customer;
import com.project.limiter.model.protection.TenantProtection;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface CustomerRepository extends JpaRepository<Customer, UUID> {
    Optional<Customer> findByEmail(String email);
    boolean existsByRegistrationFingerprint(String registrationFingerprint);

    boolean existsByNormalizedEmail(String normalizedEmail);

    long countByRegistrationFingerprintAndCreatedAtAfter(String registrationFingerprint, LocalDateTime createdAfter);

    /** Loads only the tenant protection settings, without the rest of the customer row. */
    @Query("select c.protection from Customer c where c.id = :id")
    Optional<TenantProtection> findProtectionById(@Param("id") UUID id);
}
