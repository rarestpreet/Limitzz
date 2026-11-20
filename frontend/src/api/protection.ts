import { apiFetch } from './client';
import { ProtectionSettings, UpdateProtectionRequest } from '../types/protection';

export async function fetchProtectionSettings(): Promise<ProtectionSettings> {
  return apiFetch<ProtectionSettings>('/customers/me/protection');
}

/** Replaces the account's signal modes; an empty map resets them to the global defaults. */
export async function updateProtectionSettings(payload: UpdateProtectionRequest): Promise<ProtectionSettings> {
  return apiFetch<ProtectionSettings>('/customers/me/protection', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}
