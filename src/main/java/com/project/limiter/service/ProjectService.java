package com.project.limiter.service;

import com.project.limiter.dto.request.CreateProjectRequest;
import com.project.limiter.dto.request.UpdateProjectRequest;
import com.project.limiter.dto.response.PageResponse;
import com.project.limiter.dto.response.ProjectResponse;
import com.project.limiter.model.enums.ProjectStatus;
import org.springframework.data.domain.Pageable;

import java.util.UUID;

public interface ProjectService {

    ProjectResponse createProject(UUID customerId, CreateProjectRequest request);

    PageResponse<ProjectResponse> getProjects(UUID customerId, ProjectStatus status, String name, Pageable pageable);

    ProjectResponse getProjectById(UUID customerId, UUID projectId);

    ProjectResponse updateProject(UUID customerId, UUID projectId, UpdateProjectRequest request);

    void deleteProject(UUID customerId, UUID projectId);
}

