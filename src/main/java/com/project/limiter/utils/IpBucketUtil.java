package com.project.limiter.utils;

import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;

/**
 * Groups addresses into networks one actor usually controls: /24 for IPv4, /48 for IPv6 (a single
 * customer is often given a whole /48 or /56, so per-address IPv6 limits are trivially avoided).
 */
public final class IpBucketUtil {

    private IpBucketUtil() {
    }

    public static String bucket(String ip) {
        if (ip == null || ip.isBlank()) {
            return "unknown";
        }
        String candidate = ip.trim();
        // Only parse literal addresses; never trigger a DNS lookup
        if (!candidate.matches("[0-9a-fA-F:.%]+")) {
            return candidate;
        }
        try {
            InetAddress address = InetAddress.getByName(candidate);
            byte[] bytes = address.getAddress();
            if (address instanceof Inet4Address) {
                return (bytes[0] & 0xFF) + "." + (bytes[1] & 0xFF) + "." + (bytes[2] & 0xFF) + ".0/24";
            }
            if (address instanceof Inet6Address) {
                return String.format("%x:%x:%x::/48",
                        ((bytes[0] & 0xFF) << 8) | (bytes[1] & 0xFF),
                        ((bytes[2] & 0xFF) << 8) | (bytes[3] & 0xFF),
                        ((bytes[4] & 0xFF) << 8) | (bytes[5] & 0xFF));
            }
        } catch (Exception ignored) {
            // Not a literal address: fall through and use it as-is
        }
        return candidate;
    }
}
