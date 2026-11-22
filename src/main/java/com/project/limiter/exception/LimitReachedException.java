package com.project.limiter.exception;

/** An account reached its cap on projects or policies (403). */
public class LimitReachedException extends RuntimeException {

    public LimitReachedException(String message) {
        super(message);
    }
}
