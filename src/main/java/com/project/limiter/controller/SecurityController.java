package com.project.limiter.controller;

import com.project.limiter.dto.request.LoginRequest;
import com.project.limiter.dto.request.OtpRequestDto;
import com.project.limiter.dto.request.PasswordResetRequest;
import com.project.limiter.dto.request.RegisterRequest;
import com.project.limiter.dto.response.CustomerResponse;
import com.project.limiter.dto.response.LoginResponse;
import com.project.limiter.service.SecurityService;
import com.project.limiter.utils.ClientIpUtil;
import com.project.limiter.utils.RequestTraitsUtil;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import static org.springframework.http.HttpHeaders.AUTHORIZATION;

@RestController
@io.swagger.v3.oas.annotations.tags.Tag(name = "Authentication", description = "Public.")
@RequestMapping("/auth")
@RequiredArgsConstructor
public class SecurityController {

    private final SecurityService securityService;

    @PostMapping("/register")
    public ResponseEntity<CustomerResponse> register(
            @Valid @RequestBody RegisterRequest request,
            HttpServletRequest servletRequest) {
        CustomerResponse response = securityService.register(request, RequestTraitsUtil.extract(servletRequest));
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/login")
    public ResponseEntity<LoginResponse> login(
            @Valid @RequestBody LoginRequest request,
            HttpServletRequest servletRequest) {
        String clientIp = ClientIpUtil.extractClientIp(servletRequest);
        LoginResponse response = securityService.login(request, clientIp);
        return ResponseEntity.ok(response);
    }

    @PostMapping("/password-otp-generate")
    public ResponseEntity<String> generatePasswordOtp(
            @Valid @RequestBody OtpRequestDto request,
            HttpServletRequest servletRequest) {
        String clientIp = ClientIpUtil.extractClientIp(servletRequest);
        securityService.generatePasswordOtp(request, clientIp);
        return ResponseEntity.ok("OTP sent successfully to email");
    }

    @PostMapping("/password-reset")
    public ResponseEntity<String> resetPassword(@Valid @RequestBody PasswordResetRequest request) {
        securityService.resetPassword(request);
        return ResponseEntity.ok("Password reset successfully");
    }

    @PostMapping("/logout")
    public ResponseEntity<String> logout(@RequestHeader(value = AUTHORIZATION, required = false) String authHeader) {
        if (authHeader != null && !authHeader.isBlank()) {
            securityService.logout(authHeader);
        }
        SecurityContextHolder.clearContext();
        return ResponseEntity.ok("Customer logged out successfully");
    }
}
