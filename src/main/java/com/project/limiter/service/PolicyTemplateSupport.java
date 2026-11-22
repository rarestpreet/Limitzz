package com.project.limiter.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.project.limiter.config.AnchoredWindowConfig;
import com.project.limiter.config.TokenBucketConfig;
import com.project.limiter.exception.InvalidPolicyConfigurationException;
import com.project.limiter.model.Policy;
import com.project.limiter.model.enums.AlgorithmType;
import com.project.limiter.model.enums.FailMode;
import com.project.limiter.model.protection.PolicyTemplate;
import com.project.limiter.model.strategy.IpKeyStrategy;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validator;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.Objects;
import java.util.Set;

/** Validation, defaults and comparison of policy templates used for auto-created policies. */
@Component
@RequiredArgsConstructor
public class PolicyTemplateSupport {

    private final Validator validator;
    private final ObjectMapper objectMapper;

    /** Token bucket, 60 per minute per IP (burst 60, one token per second), FAIL_OPEN. */
    public static PolicyTemplate serverDefault() {
        return PolicyTemplate.builder()
                .algorithmType(AlgorithmType.TOKEN_BUCKET)
                .algorithmConfig(TokenBucketConfig.builder().capacity(60).refillRate(1).refillIntervalMs(1000).ttlMs(120_000).build())
                .keyStrategy(new IpKeyStrategy())
                .failMode(FailMode.FAIL_OPEN)
                .build();
    }

    /** Throws InvalidPolicyConfigurationException (400) naming the field when the template cannot create a policy. */
    public void validate(PolicyTemplate template, String field) {
        if (template.getAlgorithmType() == null) {
            throw new InvalidPolicyConfigurationException(field + ".algorithmType is required");
        }
        if (template.getAlgorithmConfig() == null) {
            throw new InvalidPolicyConfigurationException(field + ".algorithmConfig is required");
        }
        if (template.getKeyStrategy() == null) {
            throw new InvalidPolicyConfigurationException(field + ".keyStrategy is required");
        }
        if (template.getFailMode() == null) {
            throw new InvalidPolicyConfigurationException(field + ".failMode is required");
        }
        if (template.getAlgorithmType() == AlgorithmType.TOKEN_BUCKET && !(template.getAlgorithmConfig() instanceof TokenBucketConfig)) {
            throw new InvalidPolicyConfigurationException(field + ".algorithmType is TOKEN_BUCKET but algorithmConfig lacks "
                    + "capacity, refillRate, refillIntervalMs or ttlMs");
        }
        if (template.getAlgorithmType() == AlgorithmType.ANCHORED_WINDOW && !(template.getAlgorithmConfig() instanceof AnchoredWindowConfig)) {
            throw new InvalidPolicyConfigurationException(field + ".algorithmType is ANCHORED_WINDOW but algorithmConfig lacks limit or windowMs");
        }
        Set<ConstraintViolation<Object>> violations = validator.validate((Object) template.getAlgorithmConfig());
        if (!violations.isEmpty()) {
            ConstraintViolation<Object> first = violations.iterator().next();
            throw new InvalidPolicyConfigurationException(field + ".algorithmConfig." + first.getPropertyPath() + ": " + first.getMessage());
        }
    }

    /** True when the template would create a different policy than the existing one. */
    public boolean differs(PolicyTemplate template, Policy policy) {
        return template.getAlgorithmType() != policy.getAlgorithmType()
                || template.getFailMode() != policy.getFailMode()
                || !Objects.equals(objectMapper.valueToTree(template.getAlgorithmConfig()), objectMapper.valueToTree(policy.getAlgorithmConfig()))
                || !Objects.equals(objectMapper.valueToTree(template.getKeyStrategy()), objectMapper.valueToTree(policy.getKeyStrategy()));
    }
}
