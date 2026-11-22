package com.project.limiter.repository;

import com.project.limiter.model.TrafficOverride;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface TrafficOverrideRepository extends JpaRepository<TrafficOverride, UUID> {

    @Query("select o from TrafficOverride o where o.customerId = :customerId and o.revokedAt is null "
            + "and (o.expiresAt is null or o.expiresAt > :now)")
    List<TrafficOverride> findActive(@Param("customerId") UUID customerId, @Param("now") Instant now);

    @Query("select o from TrafficOverride o where o.customerId = :customerId and o.revokedAt is null "
            + "and (o.expiresAt is null or o.expiresAt > :now)")
    Page<TrafficOverride> findActive(@Param("customerId") UUID customerId, @Param("now") Instant now, Pageable pageable);

    Page<TrafficOverride> findByCustomerId(UUID customerId, Pageable pageable);

    Optional<TrafficOverride> findByIdAndCustomerId(UUID id, UUID customerId);
}
