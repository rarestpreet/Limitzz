package com.project.limiter.security;

import com.project.limiter.config.IdentityProperties;
import com.project.limiter.model.identity.GuestIdentity;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

/**
 * HTTP side of the guest token: reads the cookie and header copies, and writes both back when the token
 * is new or rotated. Kept out of the controllers so they only extract and delegate.
 */
@Component
@RequiredArgsConstructor
public class GuestTokenSupport {

    public static final String TOKEN_HEADER = "X-Guest-Token";

    private final IdentityProperties properties;

    public String readCookie(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return null;
        }
        String name = properties.getGuestToken().getCookieName();
        for (Cookie cookie : cookies) {
            if (name.equals(cookie.getName())) {
                return cookie.getValue();
            }
        }
        return null;
    }

    public String readHeader(HttpServletRequest request) {
        return request.getHeader(TOKEN_HEADER);
    }

    /** Always echoes the current token in the header; sets the cookie only when it changed. */
    public void write(HttpServletResponse response, GuestIdentity identity) {
        response.setHeader(TOKEN_HEADER, identity.token());
        if (!identity.refreshed()) {
            return;
        }
        IdentityProperties.GuestToken config = properties.getGuestToken();
        ResponseCookie cookie = ResponseCookie.from(config.getCookieName(), identity.token())
                .httpOnly(true)
                .secure(config.isCookieSecure())
                .sameSite(config.getCookieSameSite())
                .path("/")
                .maxAge(config.getTtl())
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }
}
