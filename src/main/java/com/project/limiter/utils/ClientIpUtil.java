package com.project.limiter.utils;

import jakarta.servlet.http.HttpServletRequest;

public final class ClientIpUtil {

    public static String extractClientIp(HttpServletRequest request) {
        if (request == null) {
            return "anonymous";
        }
        String xForwardedFor = request.getHeader("X-Forwarded-For");
        if (xForwardedFor != null && !xForwardedFor.isBlank()) {
            return xForwardedFor.split(",")[0].trim();
        }
        String remoteAddr = request.getRemoteAddr();
        return (remoteAddr != null && !remoteAddr.isBlank()) ? remoteAddr : "anonymous";
    }
}
