package com.project.limiter.model.decision;

import com.project.limiter.model.enums.ReasonCode;
import com.project.limiter.utils.UlidGenerator;
import lombok.Getter;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Identity and reasons of one /v1/check decision. Created per request by DecisionTraceFilter and stored
 * as a request attribute, so success responses and error responses (built by exception handlers) both
 * carry the same decisionId and reason codes.
 */
@Getter
public class DecisionTrace {

    public static final String REQUEST_ATTRIBUTE = "limitzz.decisionTrace";
    public static final String MDC_KEY = "decisionId";

    private final String decisionId = UlidGenerator.next();
    private final List<ReasonCode> reasons = new ArrayList<>(2);

    public void add(ReasonCode reason) {
        if (reason != null && !reasons.contains(reason)) {
            reasons.add(reason);
        }
    }

    public List<String> reasonNames() {
        if (reasons.isEmpty()) {
            return Collections.emptyList();
        }
        List<String> names = new ArrayList<>(reasons.size());
        for (ReasonCode reason : reasons) {
            names.add(reason.name());
        }
        return names;
    }
}
