import { apiFetch } from './client';
import { CreatePolicyRequest, Policy, PolicyQuery, PolicyStatus, UpdatePolicyRequest } from '../types/policy';
import { PageParams, PageResponse, toQuery } from '../types/pagination';

export async function fetchPoliciesByProject(
  projectId: string,
  params: Omit<PolicyQuery, 'projectId'> & PageParams = {}
): Promise<PageResponse<Policy>> {
  return apiFetch<PageResponse<Policy>>(`/projects/${projectId}/policies${toQuery(params)}`);
}

/** Policies across all of the customer's projects. */
export async function fetchPolicies(params: PolicyQuery & PageParams = {}): Promise<PageResponse<Policy>> {
  return apiFetch<PageResponse<Policy>>(`/policies${toQuery(params)}`);
}

export async function fetchPolicyById(policyId: string): Promise<Policy> {
  return apiFetch<Policy>(`/policies/${policyId}`);
}

export async function createPolicy(projectId: string, payload: CreatePolicyRequest): Promise<Policy> {
  return apiFetch<Policy>(`/projects/${projectId}/policies`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updatePolicy(policyId: string, payload: UpdatePolicyRequest): Promise<Policy> {
  return apiFetch<Policy>(`/policies/${policyId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function updatePolicyStatus(policyId: string, status: PolicyStatus): Promise<Policy> {
  return apiFetch<Policy>(`/policies/${policyId}/status?status=${status}`, {
    method: 'PATCH',
  });
}

export async function deletePolicy(policyId: string): Promise<void> {
  return apiFetch<void>(`/policies/${policyId}`, {
    method: 'DELETE',
  });
}
