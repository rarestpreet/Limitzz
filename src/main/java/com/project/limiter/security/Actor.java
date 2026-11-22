package com.project.limiter.security;

import com.project.limiter.model.enums.CreatedVia;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

/** Who is creating something and through which channel, read from the current authentication. */
public record Actor(String name, CreatedVia via) {

    public static Actor current() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof CustomerUserDetails principal) {
            return new Actor(principal.actorName(), principal.getApiKeyPrefix() != null ? CreatedVia.API : CreatedVia.CONSOLE);
        }
        return new Actor(null, CreatedVia.CONSOLE);
    }

    public static Actor autoCreate(String apiKeyPrefix) {
        return new Actor("key:" + apiKeyPrefix, CreatedVia.AUTO);
    }
}
