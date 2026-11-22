package com.project.limiter.service;

import com.project.limiter.dto.request.FeedbackRequest;
import com.project.limiter.dto.response.FeedbackResponse;

/**
 * POST /v1/feedback (A4): outcomes reported by the protected application, feeding credential-stuffing (A5)
 * and 404-ratio enumeration (A6) detection. Authenticated with the same API key as /v1/check; a decision can
 * only be reported by the tenant that owns it, and only once.
 */
public interface FeedbackService {

    FeedbackResponse accept(String rawApiKey, FeedbackRequest request);
}
