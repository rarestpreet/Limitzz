package com.project.limiter.utils;

import jakarta.servlet.http.HttpServletRequest;

public final class ClientIpUtil {

    /**
     * Returns the IP of the party that connected to this server. X-Forwarded-For is not read here:
     * Tomcat's RemoteIpValve (server.forward-headers-strategy=native) has already replaced the remote
     * address with the forwarded client IP, but only for requests arriving through a trusted proxy,
     * so a caller cannot spoof its address by sending the header itself.
     */
    public static String extractClientIp(HttpServletRequest request) {
        if (request == null) {
            return "anonymous";
        }
        String remoteAddr = request.getRemoteAddr();
        return (remoteAddr != null && !remoteAddr.isBlank()) ? remoteAddr : "anonymous";
    }
}
