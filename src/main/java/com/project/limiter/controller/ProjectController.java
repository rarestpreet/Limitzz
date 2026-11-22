package com.project.limiter.controller;

import com.project.limiter.dto.request.CreatePolicyRequest;
import com.project.limiter.dto.request.CreateProjectRequest;
import com.project.limiter.dto.request.UpdateProjectRequest;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.dto.response.PolicyResponse;
import com.project.limiter.dto.response.ProjectResponse;
import com.project.limiter.model.enums.AlgorithmType;
import com.project.limiter.model.enums.PolicyStatus;
import com.project.limiter.model.enums.ProjectStatus;
import com.project.limiter.security.CustomerUserDetails;
import com.project.limiter.service.PolicyService;
import com.project.limiter.service.ProjectService;
import com.project.limiter.utils.PageableUtil;
import jakarta.validation.Valid;
import com.project.limiter.security.Actor;
import com.project.limiter.service.ProjectProvisioner;
import com.project.limiter.utils.EntityMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@Slf4j
@RestController
@io.swagger.v3.oas.annotations.tags.Tag(name = "Projects", description = "Projects group policies; one per app or service. MANAGE-scoped API keys may create, read and update (not delete).")
@RequestMapping("/projects")
@RequiredArgsConstructor
public class ProjectController {

    private final ProjectService projectService;
    private final PolicyService policyService;
    private final ProjectProvisioner projectProvisioner;

    /**
     * Idempotent find-or-create by name (SDK start-up): 200 with the existing project, 201 when created.
     * Race-safe: concurrent callers with the same name get the same project.
     */
    @PutMapping("/by-name/{name}")
    public ResponseEntity<ProjectResponse> ensureProject(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable String name) {
        ProjectProvisioner.Provisioned provisioned =
                projectProvisioner.ensure(principal.getCustomer().getId(), name, Actor.current());
        return ResponseEntity.status(provisioned.created() ? HttpStatus.CREATED : HttpStatus.OK)
                .body(EntityMapper.toProjectResponse(provisioned.project()));
    }

    @PostMapping
    public ResponseEntity<ProjectResponse> createProject(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @Valid @RequestBody CreateProjectRequest request) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to create project: '{}' for customerId: {}", request.getName(), customerId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(projectService.createProject(customerId, request));
    }

    @GetMapping
    public ResponseEntity<PageResponse<ProjectResponse>> getProjects(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @RequestParam(required = false) ProjectStatus status,
            @RequestParam(required = false) String name,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "5") int size,
            @RequestParam(defaultValue = "createdAt,desc") String sort) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to get projects for customerId: {} (status: {}, name: {}, page: {}, size: {}, sort: {})",
                customerId, status, name, page, size, sort);
        Pageable pageable = PageableUtil.createPageable(page, size, sort, "createdAt");
        return ResponseEntity.ok(projectService.getProjects(customerId, status, name, pageable));
    }

    @GetMapping("/{projectId}")
    public ResponseEntity<ProjectResponse> getProjectById(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID projectId) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to get project by ID: {} for customerId: {}", projectId, customerId);
        return ResponseEntity.ok(projectService.getProjectById(customerId, projectId));
    }

    @PutMapping("/{projectId}")
    public ResponseEntity<ProjectResponse> updateProject(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID projectId,
            @Valid @RequestBody UpdateProjectRequest request) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to update project ID: {} for customerId: {}", projectId, customerId);
        return ResponseEntity.ok(projectService.updateProject(customerId, projectId, request));
    }

    @DeleteMapping("/{projectId}")
    public ResponseEntity<Void> deleteProject(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID projectId) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to delete project ID: {} for customerId: {}", projectId, customerId);
        projectService.deleteProject(customerId, projectId);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{projectId}/policies")
    public ResponseEntity<PolicyResponse> createPolicy(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID projectId,
            @Valid @RequestBody CreatePolicyRequest request) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to create policy for projectId: {} and customerId: {}", projectId, customerId);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(policyService.createPolicy(customerId, projectId, request));
    }

    @GetMapping("/{projectId}/policies")
    public ResponseEntity<PageResponse<PolicyResponse>> getPoliciesByProject(
            @AuthenticationPrincipal CustomerUserDetails principal,
            @PathVariable UUID projectId,
            @RequestParam(required = false) PolicyStatus status,
            @RequestParam(required = false) AlgorithmType algorithmType,
            @RequestParam(required = false) String endpoint,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "5") int size,
            @RequestParam(defaultValue = "createdAt,desc") String sort) {
        UUID customerId = principal.getCustomer().getId();
        log.info("Request to get policies for projectId: {} (status: {}, algo: {}, endpoint: {}, page: {}, size: {}, sort: {})",
                projectId, status, algorithmType, endpoint, page, size, sort);
        Pageable pageable = PageableUtil.createPageable(page, size, sort, "createdAt");
        return ResponseEntity.ok(policyService.getPolicies(customerId, projectId, status, algorithmType, endpoint, pageable));
    }
}
