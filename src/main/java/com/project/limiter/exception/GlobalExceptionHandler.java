package com.project.limiter.exception;

import com.project.limiter.model.decision.DecisionTrace;
import com.project.limiter.utils.LogThrottle;
import jakarta.servlet.http.HttpServletRequest;

import com.project.limiter.dto.response.Decision;
import com.project.limiter.dto.response.ExceptionResponseDTO;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import jakarta.validation.ConstraintViolationException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import java.time.LocalDateTime;
import java.util.List;

@Slf4j
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final long CLIENT_ERROR_LOG_INTERVAL_MS = 60_000L;


    @ExceptionHandler(UserNotFoundException.class)
    public ResponseEntity<ExceptionResponseDTO> handleUserNotFoundException(UserNotFoundException ex) {
        warnThrottled("User not found: {}", ex.getMessage());
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.NOT_FOUND.value())
                .error("User not found")
                .message(ex.getMessage())
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(response);
    }

    @ExceptionHandler(EmailAlreadyExistException.class)
    public ResponseEntity<ExceptionResponseDTO> handleEmailAlreadyExistException(EmailAlreadyExistException ex) {
        warnThrottled("Email already exists: {}", ex.getMessage());
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.CONFLICT.value())
                .error("Email already exists")
                .message(ex.getMessage())
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.CONFLICT).body(response);
    }

    @ExceptionHandler(InvalidOtpException.class)
    public ResponseEntity<ExceptionResponseDTO> handleInvalidOtpException(InvalidOtpException ex) {
        warnThrottled("Invalid OTP received: {}", ex.getMessage());
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.BAD_REQUEST.value())
                .error("Invalid OTP")
                .message(ex.getMessage())
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(response);
    }

    @ExceptionHandler(BadCredentialsException.class)
    public ResponseEntity<ExceptionResponseDTO> handleBadCredentialsException(BadCredentialsException ex) {
        warnThrottled("Bad credentials: {}", ex.getMessage());
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.UNAUTHORIZED.value())
                .error("Bad credentials")
                .message(ex.getMessage())
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(response);
    }

    @ExceptionHandler(TokenInvalidException.class)
    public ResponseEntity<ExceptionResponseDTO> handleTokenInvalidException(TokenInvalidException ex) {
        warnThrottled("Token invalid: {}", ex.getMessage());
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.UNAUTHORIZED.value())
                .error("Token invalid")
                .message(ex.getMessage())
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(response);
    }

    @ExceptionHandler(ResourceNotFoundException.class)
    public ResponseEntity<ExceptionResponseDTO> handleResourceNotFoundException(ResourceNotFoundException ex) {
        warnThrottled("Resource not found: {}", ex.getMessage());
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.NOT_FOUND.value())
                .error("Not Found")
                .message(ex.getMessage())
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(response);
    }

    @ExceptionHandler(DuplicateResourceException.class)
    public ResponseEntity<ExceptionResponseDTO> handleDuplicateResourceException(DuplicateResourceException ex) {
        warnThrottled("Duplicate resource: {}", ex.getMessage());
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.CONFLICT.value())
                .error("Conflict")
                .message(ex.getMessage())
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.CONFLICT).body(response);
    }

    @ExceptionHandler(InvalidPolicyConfigurationException.class)
    public ResponseEntity<ExceptionResponseDTO> handleInvalidPolicyConfigurationException(InvalidPolicyConfigurationException ex) {
        warnThrottled("Invalid policy configuration: {}", ex.getMessage());
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.BAD_REQUEST.value())
                .error("Invalid Policy Configuration")
                .message(ex.getMessage())
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(response);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ExceptionResponseDTO> handleValidationException(MethodArgumentNotValidException ex) {
        warnThrottled("Validation failed: {}", ex.getMessage());
        List<List<String>> fieldErrors = ex.getBindingResult().getFieldErrors().stream()
                .map(error -> List.of(error.getField(), error.getDefaultMessage()))
                .toList();

        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.BAD_REQUEST.value())
                .error("Validation failed")
                .message("Invalid input received")
                .fieldErrors(fieldErrors)
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(response);
    }

    @ExceptionHandler(ConstraintViolationException.class)
    public ResponseEntity<ExceptionResponseDTO> handleConstraintViolationException(ConstraintViolationException ex) {
        warnThrottled("Constraint violation: {}", ex.getMessage());
        List<List<String>> fieldErrors = ex.getConstraintViolations().stream()
                .map(v -> List.of(v.getPropertyPath().toString(), v.getMessage()))
                .toList();

        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.BAD_REQUEST.value())
                .error("Validation failed")
                .message("Invalid input received")
                .fieldErrors(fieldErrors)
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(response);
    }

    @ExceptionHandler(RateLimitExceededException.class)
    public ResponseEntity<ExceptionResponseDTO> handleRateLimitExceededException(RateLimitExceededException ex) {
        warnThrottled("Rate limit exceeded: {}", ex.getMessage());

        String message = ex.getMessage();
        HttpHeaders headers = new HttpHeaders();

        if (ex.getDecision() != null) {
            Decision decision = ex.getDecision();
            long cooldownMs = decision.getCooldownPeriod();
            long retryAfterSeconds = (long) Math.ceil(cooldownMs / 1000.0);
            if (retryAfterSeconds > 0) {
                headers.set(HttpHeaders.RETRY_AFTER, String.valueOf(retryAfterSeconds));
            }
        }

        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.TOO_MANY_REQUESTS.value())
                .error("Too Many Requests")
                .message(message)
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).headers(headers).body(response);
    }

    @ExceptionHandler(QuotaExceededException.class)
    public ResponseEntity<ExceptionResponseDTO> handleQuotaExceededException(QuotaExceededException ex,
                                                                             HttpServletRequest request) {
        // Decision requests report which quota ran out; DecisionReasonAdvice copies it into the body
        if (ex.getReason() != null && request.getAttribute(DecisionTrace.REQUEST_ATTRIBUTE) instanceof DecisionTrace trace) {
            trace.add(ex.getReason());
        }
        warnThrottled("Plan quota exceeded: {}", ex.getMessage());
        HttpHeaders headers = new HttpHeaders();
        if (ex.getRetryAfterSeconds() != null) {
            headers.set(HttpHeaders.RETRY_AFTER, String.valueOf(ex.getRetryAfterSeconds()));
        }
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.FORBIDDEN.value())
                .error("Quota Exceeded")
                .message(ex.getMessage())
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.FORBIDDEN).headers(headers).body(response);
    }

    @ExceptionHandler(AbuseDetectedException.class)
    public ResponseEntity<ExceptionResponseDTO> handleAbuseDetectedException(AbuseDetectedException ex) {
        warnThrottled("Abuse refused ({}): {}", ex.getCode(), ex.getMessage());
        HttpHeaders headers = new HttpHeaders();
        if (ex.getRetryAfterSeconds() != null) {
            headers.set(HttpHeaders.RETRY_AFTER, String.valueOf(ex.getRetryAfterSeconds()));
        }
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(ex.getStatus().value())
                .error(ex.getStatus().getReasonPhrase())
                .message(ex.getMessage())
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(ex.getStatus()).headers(headers).body(response);
    }

    /**
     * Malformed JSON or a value that does not fit the field (e.g. an unknown outcome code): 400 naming the field and,
     * for enums, the accepted values. Without this, Spring's exception reached the generic handler and answered 500.
     */
    @ExceptionHandler(org.springframework.http.converter.HttpMessageNotReadableException.class)
    public ResponseEntity<ExceptionResponseDTO> handleUnreadableBody(org.springframework.http.converter.HttpMessageNotReadableException ex) {
        String message = "Request body is not valid JSON or does not match the expected format";
        List<List<String>> fieldErrors = null;
        if (ex.getCause() instanceof com.fasterxml.jackson.databind.exc.InvalidFormatException invalid) {
            String field = invalid.getPath().stream()
                    .map(r -> r.getFieldName() != null ? r.getFieldName() : "[" + r.getIndex() + "]")
                    .reduce((a, b) -> b.startsWith("[") ? a + b : a + "." + b).orElse("body");
            String detail = "invalid value '" + invalid.getValue() + "'";
            Class<?> target = invalid.getTargetType();
            if (target != null && target.isEnum()) {
                detail += "; accepted values: " + java.util.Arrays.stream(target.getEnumConstants())
                        .map(String::valueOf).reduce((a, b) -> a + ", " + b).orElse("");
            }
            message = "Invalid request body";
            fieldErrors = List.of(List.of(field, detail));
        }
        warnThrottled("Unreadable request body: {}", ex.getMostSpecificCause().getMessage());
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(ExceptionResponseDTO.builder()
                .status(HttpStatus.BAD_REQUEST.value())
                .error("Bad Request")
                .message(message)
                .fieldErrors(fieldErrors)
                .timestamp(LocalDateTime.now())
                .build());
    }

    @ExceptionHandler(LimitReachedException.class)
    public ResponseEntity<ExceptionResponseDTO> handleLimitReachedException(LimitReachedException ex) {
        warnThrottled("Account limit reached: {}", ex.getMessage());
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(ExceptionResponseDTO.builder()
                .status(HttpStatus.FORBIDDEN.value())
                .error("Limit Reached")
                .message(ex.getMessage())
                .timestamp(LocalDateTime.now())
                .build());
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ExceptionResponseDTO> handleIllegalArgumentException(IllegalArgumentException ex) {
        warnThrottled("Bad request: {}", ex.getMessage());
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.BAD_REQUEST.value())
                .error("Bad Request")
                .message(ex.getMessage())
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(response);
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ExceptionResponseDTO> handleAccessDeniedException(AccessDeniedException ex) {
        warnThrottled("Access denied: {}", ex.getMessage());
        String message = (ex.getMessage() != null && !ex.getMessage().isBlank())
                ? ex.getMessage()
                : "Access denied: You do not have permission to access this resource";
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.FORBIDDEN.value())
                .error("Forbidden")
                .message(message)
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(response);
    }

    @ExceptionHandler(AuthenticationException.class)
    public ResponseEntity<ExceptionResponseDTO> handleAuthenticationException(AuthenticationException ex) {
        warnThrottled("Authentication failed: {}", ex.getMessage());
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.UNAUTHORIZED.value())
                .error("Unauthorized")
                .message(ex.getMessage() != null ? ex.getMessage() : "Authentication failed")
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(response);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ExceptionResponseDTO> handleNoResourceFoundException(NoResourceFoundException ex) {
        warnThrottled("Resource not found: {}", ex.getMessage());
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.NOT_FOUND.value())
                .error("Not Found")
                .message("Endpoint not found: " + ex.getResourcePath())
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(response);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ExceptionResponseDTO> handleGenericException(Exception ex) {
        log.error("Unhandled exception: ", ex);
        ExceptionResponseDTO response = ExceptionResponseDTO.builder()
                .status(HttpStatus.INTERNAL_SERVER_ERROR.value())
                .error("Internal Server Error")
                .message(ex.getMessage())
                .timestamp(LocalDateTime.now())
                .build();
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(response);
    }

    /**
     * Client errors repeat in floods (an attacker retrying a bad key, a client ignoring its quota). Log each
     * kind of message at most once a minute; the per-request detail stays available at DEBUG.
     */
    private static void warnThrottled(String template, Object... args) {
        // Keyed by message template, not by its arguments: rotating IPs or keys must not defeat the throttle
        String key = template;
        if (LogThrottle.shouldLog(key, CLIENT_ERROR_LOG_INTERVAL_MS)) {
            log.warn(template, args);
        } else if (log.isDebugEnabled()) {
            log.debug(template, args);
        }
    }
}
