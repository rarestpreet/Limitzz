package com.project.limiter.service;

import com.project.limiter.model.Policy;
import com.project.limiter.model.enums.SignalMode;
import com.project.limiter.model.enums.SignalName;

import java.util.UUID;

/**
 * Resolves the rollout mode of a signal for one request: policy setting, else tenant setting,
 * else the global default, else OFF. Platform-scoped signals use the global default only.
 */
public interface SignalModeResolver {

    SignalMode resolve(SignalName signal, Policy policy, UUID customerId);
}
