package com.project.limiter.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.project.limiter.config.AuthRateLimiterProperties;
import com.project.limiter.dto.response.ExceptionResponseDTO;
import com.project.limiter.model.enums.ServiceName;
import com.project.limiter.service.ServiceHealthRegistry;
import com.project.limiter.utils.ClientIpUtil;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.LocalDateTime;

@Slf4j
@Component
@RequiredArgsConstructor
public class AuthRateLimitingFilter extends OncePerRequestFilter {

    private final RedisTemplate<String, Object> redisTemplate;
    private final ServiceHealthRegistry serviceHealthRegistry;
    private final AuthRateLimiterProperties authProperties;

    private final ObjectMapper objectMapper = new ObjectMapper().registerModule(new JavaTimeModule());

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String uri = request.getRequestURI();

        // Only enforce IP flood defense on sensitive auth endpoints
        if (!isAuthEndpoint(uri)) {
            filterChain.doFilter(request, response);
            return;
        }

        if (!serviceHealthRegistry.isServiceUp(ServiceName.REDIS)) {
            log.debug("Redis unavailable; skipping auth IP flood check");
            filterChain.doFilter(request, response);
            return;
        }

        String clientIp = ClientIpUtil.extractClientIp(request);
        String rateKey = authProperties.getPrefixes().getFloodIp() + clientIp;

        try {
            Long count = redisTemplate.opsForValue().increment(rateKey);
            if (count != null && count == 1L) {
                redisTemplate.expire(rateKey, authProperties.getFloodWindow());
            }

            if (count != null && count > authProperties.getMaxAuthRequestsPerMinutePerIp()) {
                log.warn("Auth endpoint flood detected from IP '{}' on URI '{}': count={}", clientIp, uri, count);
                long retryAfterSec = authProperties.getFloodWindow().toSeconds();
                response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
                response.setHeader(HttpHeaders.RETRY_AFTER, String.valueOf(retryAfterSec));
                response.setContentType(MediaType.APPLICATION_JSON_VALUE);

                ExceptionResponseDTO responseDTO = ExceptionResponseDTO.builder()
                        .status(HttpStatus.TOO_MANY_REQUESTS.value())
                        .error("Too Many Requests")
                        .message("Too many authentication requests from this IP. Please wait " + retryAfterSec + " seconds.")
                        .timestamp(LocalDateTime.now())
                        .build();

                objectMapper.writeValue(response.getOutputStream(), responseDTO);
                return;
            }
        } catch (Exception ex) {
            log.warn("Could not evaluate auth IP flood rate limit: {}", ex.getMessage());
        }

        filterChain.doFilter(request, response);
    }

    private boolean isAuthEndpoint(String uri) {
        return uri.startsWith("/auth/") || uri.startsWith("/customers/login") || uri.startsWith("/customers/password-");
    }
}
