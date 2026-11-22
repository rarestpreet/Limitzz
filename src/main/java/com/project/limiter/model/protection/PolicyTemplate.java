package com.project.limiter.model.protection;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.project.limiter.config.AlgorithmConfig;
import com.project.limiter.model.enums.AlgorithmType;
import com.project.limiter.model.enums.FailMode;
import com.project.limiter.model.strategy.KeyStrategyConfig;
import jakarta.validation.Valid;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Settings for a policy created on the fly by /v1/check (createIfNotExist): sent with the check, or stored as the
 * account's default. All four fields are required when a template is given; it is only ever used to create a
 * policy, never to change an existing one.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class PolicyTemplate {

    private AlgorithmType algorithmType;

    @Valid
    private AlgorithmConfig algorithmConfig;

    private KeyStrategyConfig keyStrategy;

    private FailMode failMode;
}
