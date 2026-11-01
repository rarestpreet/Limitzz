package com.project.limiter.service;

import com.project.limiter.dto.request.LoginRequest;
import com.project.limiter.dto.request.OtpRequestDto;
import com.project.limiter.dto.request.PasswordResetRequest;
import com.project.limiter.dto.request.RegisterRequest;
import com.project.limiter.dto.response.CustomerResponse;
import com.project.limiter.dto.response.LoginResponse;

public interface SecurityService {

    CustomerResponse register(RegisterRequest request);

    CustomerResponse register(RegisterRequest request, String clientIp);

    LoginResponse login(LoginRequest request, String clientIp);

    void generatePasswordOtp(OtpRequestDto request);

    void generatePasswordOtp(OtpRequestDto request, String clientIp);

    void resetPassword(PasswordResetRequest request);

    void logout(String token);
}
