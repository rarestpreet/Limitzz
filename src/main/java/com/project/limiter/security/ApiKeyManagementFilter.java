package com.project.limiter.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.project.limiter.dto.response.ExceptionResponseDTO;
import com.project.limiter.model.ApiKey;
import com.project.limiter.model.Customer;
import com.project.limiter.model.enums.ApiKeyScope;
import com.project.limiter.model.enums.CustomerAccountStatus;
import com.project.limiter.repository.CustomerRepository;
import com.project.limiter.service.ApiKeyService;
import com.project.limiter.utils.ClientIpUtil;
import com.project.limiter.utils.IpAddressMatcherUtil;
import com.project.limiter.utils.LogThrottle;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.LocalDateTime;

/**
 * Management by API key (roadmap 4.2): an X-API-Key with the MANAGE scope may create, read and update the
 * account's projects and policies (/projects/**, /policies/**). Deleting, API keys, account settings, overrides
 * and red zones stay session-only. The key's allowed server IPs apply. Requests with a Bearer token are left to
 * the session filter.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ApiKeyManagementFilter extends OncePerRequestFilter {

    public static final String API_KEY_HEADER = "X-API-Key";

    private final ApiKeyService apiKeyService;
    private final CustomerRepository customerRepository;
    private final ObjectMapper objectMapper = new ObjectMapper().registerModule(new JavaTimeModule());

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String auth = request.getHeader(HttpHeaders.AUTHORIZATION);
        return request.getHeader(API_KEY_HEADER) == null
                || (auth != null && auth.startsWith("Bearer "))
                || !isManagementPath(request.getRequestURI())
                || "OPTIONS".equalsIgnoreCase(request.getMethod());
    }

    static boolean isManagementPath(String uri) {
        return uri.equals("/projects") || uri.startsWith("/projects/") || uri.equals("/policies") || uri.startsWith("/policies/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        ApiKey apiKey = apiKeyService.authenticateApiKey(request.getHeader(API_KEY_HEADER).trim());
        if (apiKey == null) {
            reject(response, HttpStatus.UNAUTHORIZED, "Invalid, expired, or inactive API key");
            return;
        }
        if (!apiKey.hasScope(ApiKeyScope.MANAGE)) {
            reject(response, HttpStatus.FORBIDDEN,
                    "This API key does not have the MANAGE scope (API_KEY_SCOPE). Grant it in Key Studio to manage projects and policies.");
            return;
        }
        if ("DELETE".equalsIgnoreCase(request.getMethod())) {
            reject(response, HttpStatus.FORBIDDEN, "Deleting projects and policies requires a console session, not an API key");
            return;
        }
        String callerIp = ClientIpUtil.extractClientIp(request);
        if (apiKey.getAllowedIps() != null && !apiKey.getAllowedIps().isBlank()
                && (callerIp == null || !IpAddressMatcherUtil.matches(callerIp, apiKey.getAllowedIps()))) {
            reject(response, HttpStatus.FORBIDDEN,
                    "Calling IP " + (callerIp != null ? callerIp : "unknown") + " is not authorized for this API key");
            return;
        }
        Customer customer = customerRepository.findById(apiKey.getCustomer().getId()).orElse(null);
        if (customer == null || customer.getStatus() != CustomerAccountStatus.ACTIVE) {
            reject(response, HttpStatus.UNAUTHORIZED, "The account of this API key is not active");
            return;
        }
        CustomerUserDetails principal = new CustomerUserDetails(customer, apiKey.getPrefix());
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities()));
        chain.doFilter(request, response);
    }

    private void reject(HttpServletResponse response, HttpStatus status, String message) throws IOException {
        if (LogThrottle.shouldLog("api-key-manage:" + status.value(), 60_000L)) {
            log.warn("Management call with API key refused ({}): {}", status.value(), message);
        }
        response.setStatus(status.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        objectMapper.writeValue(response.getOutputStream(), ExceptionResponseDTO.builder()
                .status(status.value())
                .error(status.getReasonPhrase())
                .message(message)
                .timestamp(LocalDateTime.now())
                .build());
    }
}
