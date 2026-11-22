package com.project.limiter.model;

import com.project.limiter.model.enums.RedZoneDimension;
import com.project.limiter.model.enums.RedZoneLevel;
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

import java.util.UUID;

/** One red zone level change or operator action (A7 history). Append-only. */
@Entity
@Table(name = "red_zone_events")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
public class RedZoneEvent extends BaseModel {

    public enum Source {
        DETECTOR,
        OPERATOR
    }

    @Column(name = "customer_id", nullable = false)
    private UUID customerId;

    @Enumerated(EnumType.STRING)
    @Column(name = "dimension", nullable = false, length = 20)
    private RedZoneDimension dimension;

    @Column(name = "value", nullable = false, length = 255)
    private String value;

    @Enumerated(EnumType.STRING)
    @Column(name = "level_before", nullable = false, length = 10)
    private RedZoneLevel levelBefore;

    @Enumerated(EnumType.STRING)
    @Column(name = "level_after", nullable = false, length = 10)
    private RedZoneLevel levelAfter;

    @Column(name = "reason", nullable = false, length = 64)
    private String reason;

    @Enumerated(EnumType.STRING)
    @Column(name = "source", nullable = false, length = 10)
    private Source source;

    @Column(name = "actor", length = 255)
    private String actor;

    @Column(name = "note", length = 500)
    private String note;
}
