package com.project.limiter.dto.response;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * linked is false when the decision is unknown here: older than the link window (5 minutes by default),
 * already reported, decided by another instance, or from a tenant with the feedback detectors switched off.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class FeedbackResponse {

    private String decisionId;
    private boolean accepted;
    private boolean linked;
}
