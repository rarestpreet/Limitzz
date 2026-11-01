package com.project.limiter.utils;

import lombok.extern.slf4j.Slf4j;
import org.springframework.security.web.util.matcher.IpAddressMatcher;

@Slf4j
public final class IpAddressMatcherUtil {

    private IpAddressMatcherUtil() {}

    /**
     * Verifies if a given client IP matches any of the comma-separated IPs or CIDR blocks.
     * If allowedIps is null or blank, returns true (unrestricted).
     *
     * Example formats supported:
     * - "192.168.1.10" (single IPv4)
     * - "10.0.0.0/16" (IPv4 CIDR block)
     * - "2001:db8::/32" (IPv6 CIDR block)
     * - "127.0.0.1, 10.0.0.0/8, 192.168.1.50" (multi-value list)
     */
    public static boolean matches(String clientIp, String allowedIps) {
        if (allowedIps == null || allowedIps.isBlank()) {
            return true;
        }

        if (clientIp == null || clientIp.isBlank()) {
            return false;
        }

        String safeClientIp = clientIp.trim();
        String[] rules = allowedIps.split(",");

        for (String rule : rules) {
            String trimmedRule = rule.trim();
            if (trimmedRule.isEmpty()) {
                continue;
            }

            try {
                IpAddressMatcher matcher = new IpAddressMatcher(trimmedRule);
                if (matcher.matches(safeClientIp)) {
                    return true;
                }
            } catch (Exception ex) {
                log.warn("Invalid IP/CIDR rule '{}' in allowedIps list: {}", trimmedRule, ex.getMessage());
            }
        }

        return false;
    }
}
