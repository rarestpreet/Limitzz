package com.project.limiter.dto.response;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class RedZoneEventResponse {

    private UUID id;
    private String dimension;
    private String value;
    private String levelBefore;
    private String levelAfter;
    private String reason;
    private String source;
    private String actor;
    private String note;
    private LocalDateTime createdAt;
}
