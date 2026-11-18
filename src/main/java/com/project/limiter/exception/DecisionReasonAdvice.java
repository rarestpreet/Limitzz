package com.project.limiter.exception;

import com.project.limiter.dto.response.ExceptionResponseDTO;
import com.project.limiter.model.decision.DecisionTrace;
import com.project.limiter.model.enums.ReasonCode;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;

/**
 * Adds decisionId and reason codes to error bodies produced for /v1/check. Reasons recorded by the
 * gateway are used as-is; errors raised before the gateway could record one (body validation,
 * unexpected failures) get a reason derived from the HTTP status. Other endpoints are untouched.
 */
@RestControllerAdvice
public class DecisionReasonAdvice implements ResponseBodyAdvice<Object> {

    @Override
    public boolean supports(MethodParameter returnType, Class<? extends HttpMessageConverter<?>> converterType) {
        return true;
    }

    @Override
    public Object beforeBodyWrite(Object body, MethodParameter returnType, MediaType selectedContentType,
                                  Class<? extends HttpMessageConverter<?>> selectedConverterType,
                                  ServerHttpRequest request, ServerHttpResponse response) {
        if (!(body instanceof ExceptionResponseDTO error) || !(request instanceof ServletServerHttpRequest servletRequest)) {
            return body;
        }
        Object attribute = servletRequest.getServletRequest().getAttribute(DecisionTrace.REQUEST_ATTRIBUTE);
        if (!(attribute instanceof DecisionTrace trace)) {
            return body;
        }
        if (trace.getReasons().isEmpty()) {
            trace.add(fromStatus(error.getStatus()));
        }
        error.setDecisionId(trace.getDecisionId());
        error.setReasons(trace.reasonNames());
        return error;
    }

    private static ReasonCode fromStatus(int status) {
        return switch (status) {
            case 400 -> ReasonCode.INVALID_REQUEST;
            case 401 -> ReasonCode.API_KEY_INVALID;
            case 404 -> ReasonCode.POLICY_NOT_FOUND;
            case 429 -> ReasonCode.RATE_LIMIT_EXCEEDED;
            default -> ReasonCode.INTERNAL_ERROR;
        };
    }
}
