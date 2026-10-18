package com.project.limiter.dto.request;

import com.project.limiter.model.enums.FailMode;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.Map;
import java.util.UUID;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RateLimitTestRequest {

    private UUID policyId;
    private UUID projectId;
    private String endpoint;
    private String userId;
    private String clientIp;
    private String bucketKey;
    private FailMode failMode;
    private Map<String, String> customHeaders;
}
