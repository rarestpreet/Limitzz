package com.project.limiter.service.impl;

import com.project.limiter.dto.request.LoginRequest;
import com.project.limiter.dto.request.OtpRequestDto;
import com.project.limiter.dto.request.PasswordResetRequest;
import com.project.limiter.dto.request.RegisterRequest;
import com.project.limiter.dto.response.CustomerResponse;
import com.project.limiter.dto.response.LoginResponse;
import com.project.limiter.exception.BadCredentialsException;
import com.project.limiter.exception.EmailAlreadyExistException;
import com.project.limiter.exception.InvalidOtpException;
import com.project.limiter.exception.UserNotFoundException;
import com.project.limiter.model.Customer;
import com.project.limiter.model.enums.CustomerAccountStatus;
import com.project.limiter.repository.CustomerRepository;
import com.project.limiter.service.AuthRateLimiterService;
import com.project.limiter.service.EmailService;
import com.project.limiter.service.SecurityService;
import com.project.limiter.utils.EntityMapper;
import com.project.limiter.utils.HashUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.security.SecureRandom;
import java.time.Duration;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class SecurityServiceImpl implements SecurityService {

    private final CustomerRepository customerRepository;
    private final RedisTemplate<String, Object> redisTemplate;
    private final EmailService emailService;
    private final PasswordEncoder passwordEncoder;
    private final AuthRateLimiterService authRateLimiterService;

    private static final Duration SESSION_TTL = Duration.ofHours(4);
    private static final Duration OTP_TTL = Duration.ofMinutes(5);
    private static final SecureRandom RANDOM = new SecureRandom();

    @Override
    public CustomerResponse register(RegisterRequest request) {
        return register(request, "unknown");
    }

    @Override
    public CustomerResponse register(RegisterRequest request, String clientIp) {
        log.info("Registering new customer with email: {} from ip: {}", request.getEmail(), clientIp);
        if (customerRepository.findByEmail(request.getEmail()).isPresent()) {
            throw new EmailAlreadyExistException("Email " + request.getEmail() + " is already registered");
        }

        // Anti-abuse: compute registration fingerprint from IP and client fingerprint
        String ipPart = (clientIp != null && !clientIp.isBlank()) ? clientIp.trim() : "unknown";
        String fpPart = (request.getFingerprint() != null && !request.getFingerprint().isBlank())
                ? request.getFingerprint().trim()
                : "guest-default";
        String registrationFingerprint = HashUtil.hashSha256(ipPart + ":" + fpPart);

        if (customerRepository.existsByRegistrationFingerprint(registrationFingerprint)) {
            log.warn("Free tier abuse detected: duplicate account registration attempted for fingerprint: {}", registrationFingerprint);
            throw new IllegalArgumentException("An account has already been registered from this device or network. Free tier is limited to one account per user.");
        }

        String hashedPassword = passwordEncoder.encode(request.getPassword());
        Customer customer = Customer.builder()
                .name(request.getName())
                .email(request.getEmail())
                .password(hashedPassword)
                .status(CustomerAccountStatus.ACTIVE)
                .registrationFingerprint(registrationFingerprint)
                .build();

        Customer saved = customerRepository.save(customer);
        return EntityMapper.toCustomerResponse(saved);
    }

    @Override
    public LoginResponse login(LoginRequest request, String clientIp) {
        log.info("Customer login attempt for email: {} from ip: {}", request.getEmail(), clientIp);

        // Pre-check brute-force lockout for user composite and client IP
        authRateLimiterService.checkLoginAllowed(clientIp, request.getEmail());

        Customer customer = customerRepository.findByEmail(request.getEmail()).orElse(null);

        if (customer == null || customer.getStatus() != CustomerAccountStatus.ACTIVE
                || !passwordEncoder.matches(request.getPassword(), customer.getPassword())) {
            // Record failure to update brute-force counters and trigger temporary lockouts
            authRateLimiterService.recordLoginFailure(clientIp, request.getEmail());
            throw new BadCredentialsException("Invalid email or password");
        }

        // On successful authentication, clear any prior accumulated failure counter
        authRateLimiterService.recordLoginSuccess(clientIp, request.getEmail());

        String token = UUID.randomUUID().toString();
        String sessionKey = "session:" + token;
        redisTemplate.opsForValue().set(sessionKey, customer.getId().toString(), SESSION_TTL);

        return LoginResponse.builder()
                .token(token)
                .customerId(customer.getId())
                .email(customer.getEmail())
                .name(customer.getName())
                .build();
    }

    @Override
    public void generatePasswordOtp(OtpRequestDto request) {
        generatePasswordOtp(request, "unknown");
    }

    @Override
    public void generatePasswordOtp(OtpRequestDto request, String clientIp) {
        log.info("Generating password reset OTP for email: {} from ip: {}", request.getEmail(), clientIp);

        // Throttles OTP generation volume per user and per IP to block email bombing
        authRateLimiterService.checkAndRecordOtpRequest(clientIp, request.getEmail());

        Customer customer = customerRepository.findByEmail(request.getEmail())
                .orElseThrow(() -> new UserNotFoundException("Customer not found with email: " + request.getEmail()));

        if (customer.getStatus() == CustomerAccountStatus.TERMINATED) {
            throw new UserNotFoundException("Customer account is terminated");
        }

        String otp = String.format("%06d", RANDOM.nextInt(1000000));
        String otpKey = "otp:" + request.getEmail();
        redisTemplate.opsForValue().set(otpKey, otp, OTP_TTL);

        emailService.sendPassResetEmail(request.getEmail(), otp);
    }

    @Override
    public void resetPassword(PasswordResetRequest request) {
        log.info("Resetting password for email: {}", request.getEmail());
        Customer customer = customerRepository.findByEmail(request.getEmail())
                .orElseThrow(() -> new UserNotFoundException("Customer not found with email: " + request.getEmail()));

        String otpKey = "otp:" + request.getEmail();
        Object storedOtp = redisTemplate.opsForValue().get(otpKey);

        if (storedOtp == null || !storedOtp.toString().equals(request.getOtp())) {
            throw new InvalidOtpException("Invalid or expired OTP");
        }

        redisTemplate.delete(otpKey);

        String newHashedPassword = passwordEncoder.encode(request.getNewPassword());
        customer.setPassword(newHashedPassword);
        customer.markUpdatedAt();
        customerRepository.save(customer);
    }

    @Override
    public void logout(String token) {
        if (token == null || token.isBlank()) {
            return;
        }
        if (token.startsWith("Bearer ")) {
            token = token.substring(7).trim();
        }
        log.info("Logging out customer session for token: {}", token);
        String sessionKey = "session:" + token;
        redisTemplate.delete(sessionKey);
    }
}
