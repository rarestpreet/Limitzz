import { apiFetch } from './client';
import { ApiKey, ApiKeyCreatedResponse, ApiKeyQuery, ApiKeyStatus, CreateApiKeyRequest, UpdateApiKeyRequest } from '../types/apiKey';
import { PageParams, PageResponse, toQuery } from '../types/pagination';

export async function fetchApiKeys(params: ApiKeyQuery & PageParams = {}): Promise<PageResponse<ApiKey>> {
  return apiFetch<PageResponse<ApiKey>>(`/api-keys${toQuery(params)}`);
}

/** Number of keys with the given status, without downloading them. */
export async function countApiKeys(status: ApiKeyStatus): Promise<number> {
  const page = await fetchApiKeys({ status, size: 1 });
  return page.totalElements;
}

export async function createApiKey(payload: CreateApiKeyRequest): Promise<ApiKeyCreatedResponse> {
  return apiFetch<ApiKeyCreatedResponse>('/api-keys', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateApiKey(id: string, payload: UpdateApiKeyRequest): Promise<ApiKey> {
  return apiFetch<ApiKey>(`/api-keys/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function updateApiKeyStatus(id: string, status: ApiKeyStatus): Promise<ApiKey> {
  return apiFetch<ApiKey>(`/api-keys/${id}/status?status=${status}`, {
    method: 'PATCH',
  });
}

export async function revokeApiKey(id: string): Promise<void> {
  return apiFetch<void>(`/api-keys/${id}`, {
    method: 'DELETE',
  });
}
