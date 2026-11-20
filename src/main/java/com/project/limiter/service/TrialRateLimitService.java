package com.project.limiter.service;

import com.project.limiter.model.decision.DecisionTrace;

import com.project.limiter.dto.request.TrialCheckRequest;
import com.project.limiter.dto.response.TrialRateLimitDecision;
import com.project.limiter.model.Customer;

public interface TrialRateLimitService {

    /** Same decision as /v1/check for the console's test bench; reasons and decisionId are recorded on {@code trace}. */
    TrialRateLimitDecision checkTrialRateLimit(Customer authenticatedCustomer, String rawApiKey, TrialCheckRequest request,
                                               DecisionTrace trace);
}
