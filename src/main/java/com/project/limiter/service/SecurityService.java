package com.project.limiter.service;

import com.project.limiter.model.identity.RequestTraits;

import com.project.limiter.dto.request.LoginRequest;
import com.project.limiter.dto.request.OtpRequestDto;
import com.project.limiter.dto.request.PasswordResetRequest;
import com.project.limiter.dto.request.RegisterRequest;
import com.project.limiter.dto.response.CustomerResponse;
import com.project.limiter.dto.response.LoginResponse;

public interface SecurityService {

    CustomerResponse register(RegisterRequest request);

    /**
     * Registers a customer. Anti-abuse: at most {@code limitzz.identity.registration.max-per-device} accounts per
     * device (IP range + server-side request fingerprint) within the configured window.
     */
    CustomerResponse register(RegisterRequest request, RequestTraits traits);

    LoginResponse login(LoginRequest request, String clientIp);

    void generatePasswordOtp(OtpRequestDto request);

    void generatePasswordOtp(OtpRequestDto request, String clientIp);

    void resetPassword(PasswordResetRequest request);

    void logout(String token);
}
