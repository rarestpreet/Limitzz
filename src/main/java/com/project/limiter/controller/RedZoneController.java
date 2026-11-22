package com.project.limiter.controller;

import com.project.limiter.dto.request.PinRedZoneRequest;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.dto.response.RedZoneEventResponse;
import com.project.limiter.dto.response.RedZoneResponse;
import com.project.limiter.model.enums.RedZoneDimension;
import com.project.limiter.security.CustomerUserDetails;
import com.project.limiter.service.RedZoneService;
import com.project.limiter.utils.PageableUtil;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * Red zones of the authenticated tenant (A7): list active zones (with any ban on the same subject), read the
 * history, pin a level, or clear a zone (which also lifts the subject's ban and resets its escalation).
 */
@RestController
@io.swagger.v3.oas.annotations.tags.Tag(name = "Red zones", description = "Console session only.")
@RequestMapping("/red-zones")
@RequiredArgsConstructor
public class RedZoneController {

    private final RedZoneService redZoneService;

    @GetMapping
    public ResponseEntity<List<RedZoneResponse>> list(@AuthenticationPrincipal CustomerUserDetails principal,
                                                      @RequestParam(defaultValue = "100") int limit) {
        return ResponseEntity.ok(redZoneService.list(principal.getCustomer().getId(), limit));
    }

    @GetMapping("/history")
    public ResponseEntity<PageResponse<RedZoneEventResponse>> history(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "createdAt,desc") String sort) {
        return ResponseEntity.ok(redZoneService.history(principal.getCustomer().getId(),
                PageableUtil.createPageable(page, size, sort, "createdAt")));
    }

    @PutMapping
    public ResponseEntity<RedZoneResponse> pin(@AuthenticationPrincipal CustomerUserDetails principal,
                                               @Valid @RequestBody PinRedZoneRequest request) {
        return ResponseEntity.ok(redZoneService.pin(principal.getCustomer().getId(), request, principal.getUsername()));
    }

    @DeleteMapping
    public ResponseEntity<Map<String, Object>> clear(@AuthenticationPrincipal CustomerUserDetails principal,
                                                     @RequestParam RedZoneDimension dimension,
                                                     @RequestParam String value,
                                                     @RequestParam(required = false) String note) {
        boolean cleared = redZoneService.clear(principal.getCustomer().getId(), dimension, value, principal.getUsername(), note);
        return ResponseEntity.ok(Map.of("cleared", cleared));
    }
}
