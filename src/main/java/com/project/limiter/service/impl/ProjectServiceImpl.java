package com.project.limiter.service.impl;

import com.project.limiter.cache.PolicyCacheService;
import com.project.limiter.dto.request.CreateProjectRequest;
import com.project.limiter.dto.request.UpdateProjectRequest;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.dto.response.ProjectResponse;
import com.project.limiter.exception.DuplicateResourceException;
import com.project.limiter.exception.ResourceNotFoundException;
import com.project.limiter.model.Customer;
import com.project.limiter.model.Policy;
import com.project.limiter.model.Project;
import com.project.limiter.model.enums.PolicyStatus;
import com.project.limiter.model.enums.ProjectStatus;
import com.project.limiter.repository.CustomerRepository;
import com.project.limiter.repository.PolicyRepository;
import com.project.limiter.repository.ProjectRepository;
import com.project.limiter.service.ProjectService;
import com.project.limiter.specification.ProjectSpecification;
import com.project.limiter.utils.EntityMapper;
import com.project.limiter.security.Actor;
import com.project.limiter.service.ResourceLimitGuard;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class ProjectServiceImpl implements ProjectService {

    private final ProjectRepository projectRepository;
    private final CustomerRepository customerRepository;
    private final PolicyRepository policyRepository;
    private final PolicyCacheService policyCacheService;
    private final ResourceLimitGuard resourceLimitGuard;

    @Override
    @Transactional
    public ProjectResponse createProject(UUID customerId, CreateProjectRequest request) {
        log.info("Creating project '{}' for customerId: {}", request.getName(), customerId);

        // Verify customer exists (CustomerUserDetails guarantees they're authenticated,
        // but we still need the entity reference for the FK)
        Customer customer = customerRepository.findById(customerId)
                .orElseThrow(() -> new ResourceNotFoundException("Customer not found with ID: " + customerId));

        // Uniqueness: project name must be unique per customer
        if (projectRepository.existsByCustomerIdAndName(customerId, request.getName())) {
            throw new DuplicateResourceException(
                    "A project named '" + request.getName() + "' already exists for your account");
        }

        resourceLimitGuard.requireProjectCapacity(customerId);
        Actor actor = Actor.current();
        Project project = Project.builder()
                .customer(customer)
                .name(request.getName())
                .status(ProjectStatus.ACTIVE)
                .createdBy(actor.name())
                .createdVia(actor.via())
                .build();

        Project saved = projectRepository.save(project);
        log.info("Project created with ID: {}", saved.getId());
        return EntityMapper.toProjectResponse(saved);
    }

    @Override
    @Transactional(readOnly = true)
    public PageResponse<ProjectResponse> getProjects(UUID customerId, ProjectStatus status, String name, Pageable pageable) {
        log.info("Fetching paged projects for customerId: {} (page: {}, size: {}, sort: {})",
                customerId, pageable.getPageNumber(), pageable.getPageSize(), pageable.getSort());
        Specification<Project> spec = ProjectSpecification.build(customerId, status, name);
        Page<ProjectResponse> page = projectRepository.findAll(spec, pageable)
                .map(EntityMapper::toProjectResponse);
        return PageResponse.from(page);
    }

    @Override
    @Transactional(readOnly = true)
    public ProjectResponse getProjectById(UUID customerId, UUID projectId) {
        log.info("Fetching project ID: {} for customerId: {}", projectId, customerId);
        Project project = projectRepository.findByIdAndCustomerId(projectId, customerId)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Project not found with ID: " + projectId));
        return EntityMapper.toProjectResponse(project);
    }

    @Override
    @Transactional
    public ProjectResponse updateProject(UUID customerId, UUID projectId, UpdateProjectRequest request) {
        log.info("Updating project ID: {} for customerId: {}", projectId, customerId);

        Project project = projectRepository.findByIdAndCustomerId(projectId, customerId)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Project not found with ID: " + projectId));

        // Uniqueness check: new name must not conflict with another project of the same customer
        if (!project.getName().equals(request.getName())
                && projectRepository.existsByCustomerIdAndNameAndIdNot(customerId, request.getName(), projectId)) {
            throw new DuplicateResourceException(
                    "A project named '" + request.getName() + "' already exists for your account");
        }

        ProjectStatus previousStatus = project.getStatus();
        project.setName(request.getName());
        project.setStatus(request.getStatus());
        project.markUpdatedAt();
        Project saved = projectRepository.save(project);

        if (previousStatus != request.getStatus()) {
            cascadeProjectStatus(projectId, request.getStatus());
        }

        return EntityMapper.toProjectResponse(saved);
    }

    @Override
    @Transactional
    public void deleteProject(UUID customerId, UUID projectId) {
        log.info("Soft-deleting project ID: {} for customerId: {}", projectId, customerId);

        Project project = projectRepository.findByIdAndCustomerId(projectId, customerId)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Project not found with ID: " + projectId));

        project.setStatus(ProjectStatus.TERMINATED);
        project.markUpdatedAt();
        projectRepository.save(project);

        cascadeProjectStatus(projectId, ProjectStatus.TERMINATED);
    }

    private void cascadeProjectStatus(UUID projectId, ProjectStatus projectStatus) {
        List<Policy> policies = policyRepository.findByProjectId(projectId);
        if (policies.isEmpty()) {
            return;
        }

        for (Policy policy : policies) {
            policyCacheService.evict(policy);
            if (projectStatus == ProjectStatus.INACTIVE && policy.getStatus() == PolicyStatus.ACTIVE) {
                policy.setStatus(PolicyStatus.INACTIVE);
                policy.markUpdatedAt();
            } else if (projectStatus == ProjectStatus.TERMINATED && policy.getStatus() != PolicyStatus.TERMINATED) {
                policy.setStatus(PolicyStatus.TERMINATED);
                policy.markUpdatedAt();
            }
        }
        policyRepository.saveAll(policies);
        log.info("Cascaded project status {} to {} policies for projectId: {}", projectStatus, policies.size(), projectId);
    }
}
