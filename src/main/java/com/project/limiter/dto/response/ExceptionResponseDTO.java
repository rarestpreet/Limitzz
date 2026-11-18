package com.project.limiter.dto.response;

import com.fasterxml.jackson.annotation.JsonFormat;
import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDateTime;
import java.util.List;

@Getter
@Builder
@AllArgsConstructor
@NoArgsConstructor
public class ExceptionResponseDTO {
    private int status;

    @JsonFormat(shape = JsonFormat.Shape.STRING, pattern = "yyyy-MM-dd HH:mm:ss")
    private LocalDateTime timestamp;

    private String error;
    private String message;
    private List<List<String>> fieldErrors;

    /** Set only on /v1/check responses: identifier of the decision, for support and log correlation. */
    @Setter
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private String decisionId;

    /** Set only on /v1/check responses: machine-readable reason codes (see ReasonCode). */
    @Setter
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private List<String> reasons;
}
