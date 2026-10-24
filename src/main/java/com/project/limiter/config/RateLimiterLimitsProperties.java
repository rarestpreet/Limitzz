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

    @Data
    public static class ApiKeyLimits {
        private int maxActivePerCustomer = 2;
        private long dailyQuota = 2000L;
        private long lifetimeQuota = 10000L;
    }

    @Data
    public static class GuestLimits {
        private long lifetimeQuota = 1000L;
    }
}
