package com.project.limiter.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Data
@Configuration
@ConfigurationProperties(prefix = "limitzz.limits")
public class RateLimiterLimitsProperties {

    private ApiKeyLimits apiKey = new ApiKeyLimits();
    private GuestLimits guest = new GuestLimits();
    private ResourceLimits resources = new ResourceLimits();

    @Data
    public static class ApiKeyLimits {
        private int maxActivePerCustomer = 2;
        private long dailyQuota = 2000L;
        private long lifetimeQuota = 10000L;
    }

    /** Caps on what an account may create (console, management API and auto-creation alike). */
    @Data
    public static class ResourceLimits {
        /** Projects that are not terminated. */
        private int maxProjectsPerCustomer = 20;
        /** Policies that are not terminated, across all projects. */
        private int maxPoliciesPerCustomer = 200;
        /** Policies /v1/check may auto-create per account per minute (createIfNotExist). */
        private int maxAutoCreatesPerMinute = 10;
    }

    @Data
    public static class GuestLimits {
        private long lifetimeQuota = 1000L;
    }
}
