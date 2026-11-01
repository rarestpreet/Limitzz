import { apiFetch } from './client';
import { CreateProjectRequest, Project, ProjectQuery, UpdateProjectRequest } from '../types/project';
import { PageParams, PageResponse, toQuery } from '../types/pagination';

export async function fetchProjects(params: ProjectQuery & PageParams = {}): Promise<PageResponse<Project>> {
  return apiFetch<PageResponse<Project>>(`/projects${toQuery(params)}`);
}

export async function fetchProjectById(projectId: string): Promise<Project> {
  return apiFetch<Project>(`/projects/${projectId}`);
}

export async function createProject(payload: CreateProjectRequest): Promise<Project> {
  return apiFetch<Project>('/projects', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateProject(projectId: string, payload: UpdateProjectRequest): Promise<Project> {
  return apiFetch<Project>(`/projects/${projectId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function deleteProject(projectId: string): Promise<void> {
  return apiFetch<void>(`/projects/${projectId}`, {
    method: 'DELETE',
  });
}
