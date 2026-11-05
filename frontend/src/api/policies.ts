import { apiFetch } from './client';
import { CreatePolicyRequest, Policy, PolicyQuery, PolicyStatus, UpdatePolicyRequest } from '../types/policy';
import { PageParams, PageResponse, toQuery } from '../types/pagination';
import { normalizeKeyStrategy } from '../utils/keyStrategy';

/** Rewrites backend key strategy names to the ones the console uses; unknown strategies are kept as sent. */
export function normalizePolicy(policy: Policy): Policy {
  return { ...policy, keyStrategy: normalizeKeyStrategy(policy.keyStrategy) ?? policy.keyStrategy };
}

function normalizePage(page: PageResponse<Policy>): PageResponse<Policy> {
  return { ...page, content: (page.content ?? []).map(normalizePolicy) };
}

export async function fetchPoliciesByProject(
  projectId: string,
  params: Omit<PolicyQuery, 'projectId'> & PageParams = {}
): Promise<PageResponse<Policy>> {
  return normalizePage(await apiFetch<PageResponse<Policy>>(`/projects/${projectId}/policies${toQuery(params)}`));
}

/** Policies across all of the customer's projects. */
export async function fetchPolicies(params: PolicyQuery & PageParams = {}): Promise<PageResponse<Policy>> {
  return normalizePage(await apiFetch<PageResponse<Policy>>(`/policies${toQuery(params)}`));
}

export async function fetchPolicyById(policyId: string): Promise<Policy> {
  return normalizePolicy(await apiFetch<Policy>(`/policies/${policyId}`));
}

export async function createPolicy(projectId: string, payload: CreatePolicyRequest): Promise<Policy> {
  return normalizePolicy(await apiFetch<Policy>(`/projects/${projectId}/policies`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }));
}

export async function updatePolicy(policyId: string, payload: UpdatePolicyRequest): Promise<Policy> {
  return normalizePolicy(await apiFetch<Policy>(`/policies/${policyId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  }));
}

export async function updatePolicyStatus(policyId: string, status: PolicyStatus): Promise<Policy> {
  return normalizePolicy(await apiFetch<Policy>(`/policies/${policyId}/status?status=${status}`, {
    method: 'PATCH',
  }));
}

export async function deletePolicy(policyId: string): Promise<void> {
  return apiFetch<void>(`/policies/${policyId}`, {
    method: 'DELETE',
  });
}
