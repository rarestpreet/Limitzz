package com.project.limiter.repository;

import com.project.limiter.model.RedZoneEvent;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.UUID;

@Repository
public interface RedZoneEventRepository extends JpaRepository<RedZoneEvent, UUID> {

    Page<RedZoneEvent> findByCustomerId(UUID customerId, Pageable pageable);
}
