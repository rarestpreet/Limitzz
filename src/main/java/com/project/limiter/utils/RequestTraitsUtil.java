package com.project.limiter.utils;

import com.project.limiter.model.identity.RequestTraits;
import jakarta.servlet.http.HttpServletRequest;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Extracts {@link RequestTraits} from a servlet request (controller-side extraction, like ClientIpUtil).
 */
public final class RequestTraitsUtil {

    // Headers that change between requests of the same client, or are added by our own edge
    private static final Set<String> VOLATILE_HEADERS = Set.of(
            "cookie", "authorization", "content-length", "content-type", "x-forwarded-for", "x-forwarded-host",
            "x-forwarded-proto", "x-forwarded-port", "x-real-ip", "x-request-id", "x-guest-id", "x-guest-token",
            "x-api-key", "if-none-match", "if-modified-since", "cache-control", "pragma", "connection", "host",
            "origin", "referer", "priority", "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site", "sec-fetch-user",
            "upgrade-insecure-requests", "te", "x-ja4", "x-ja3", "x-device-signals");

    // JA4: e.g. t13d1516h2_8daaf6152771_02713d6af862; JA3: 32 hex characters (MD5)
    private static final Pattern JA4 = Pattern.compile("[tqd]\\d{2}[di]\\d{4}[0-9a-z]{2}_[0-9a-f]{12}_[0-9a-f]{12}");
    private static final Pattern JA3 = Pattern.compile("[0-9a-f]{32}");
    private static final Pattern DEVICE_SIGNAL = Pattern.compile("ds1\\.[0-9a-f]{64}");

    private RequestTraitsUtil() {
    }

    public static RequestTraits extract(HttpServletRequest request) {
        List<String> names = new ArrayList<>();
        Enumeration<String> headerNames = request.getHeaderNames();
        if (headerNames != null) {
            for (String name : Collections.list(headerNames)) {
                String lower = name.toLowerCase(Locale.ROOT);
                if (!VOLATILE_HEADERS.contains(lower) && !names.contains(lower)) {
                    names.add(lower);
                }
            }
        }
        return new RequestTraits(
                ClientIpUtil.extractClientIp(request),
                List.copyOf(names),
                userAgentFamily(request.getHeader("User-Agent")),
                normalize(request.getHeader("Accept")),
                normalize(request.getHeader("Accept-Language")),
                normalize(request.getHeader("Accept-Encoding")),
                normalize(request.getHeader("Sec-CH-UA-Platform")),
                request.getProtocol(),
                tlsFingerprint(request),
                matching(request.getHeader("X-Device-Signals"), DEVICE_SIGNAL));
    }

    /** JA4 preferred, JA3 as fallback; only values in the documented formats are kept. */
    private static String tlsFingerprint(HttpServletRequest request) {
        String ja4 = matching(request.getHeader("X-JA4"), JA4);
        if (!ja4.isEmpty()) {
            return "ja4:" + ja4;
        }
        String ja3 = matching(request.getHeader("X-JA3"), JA3);
        return ja3.isEmpty() ? "" : "ja3:" + ja3;
    }

    private static String matching(String value, Pattern pattern) {
        if (value == null) {
            return "";
        }
        String candidate = value.trim().toLowerCase(Locale.ROOT);
        return candidate.length() <= 128 && pattern.matcher(candidate).matches() ? candidate : "";
    }

    /** Browser or client family with major version, e.g. "chrome/131", "firefox/133", "curl", "python-requests". */
    static String userAgentFamily(String userAgent) {
        if (userAgent == null || userAgent.isBlank()) {
            return "none";
        }
        String ua = userAgent.toLowerCase(Locale.ROOT);
        String[][] families = {
                {"edg/", "edge"}, {"opr/", "opera"}, {"firefox/", "firefox"}, {"chrome/", "chrome"},
                {"crios/", "chrome-ios"}, {"fxios/", "firefox-ios"}, {"version/", "safari"},
        };
        for (String[] family : families) {
            int at = ua.indexOf(family[0]);
            if (at >= 0) {
                return family[1] + "/" + majorVersion(ua, at + family[0].length());
            }
        }
        String[] tools = {"curl", "wget", "python-requests", "python-urllib", "aiohttp", "go-http-client", "okhttp",
                "java", "node-fetch", "axios", "undici", "k6", "postman", "insomnia", "httpie", "headlesschrome"};
        for (String tool : tools) {
            if (ua.contains(tool)) {
                return tool;
            }
        }
        return "other";
    }

    private static String majorVersion(String ua, int start) {
        int end = start;
        while (end < ua.length() && Character.isDigit(ua.charAt(end))) {
            end++;
        }
        return end > start ? ua.substring(start, end) : "0";
    }

    private static String normalize(String value) {
        return value == null ? "" : value.trim().toLowerCase(Locale.ROOT).replace(" ", "");
    }
}
