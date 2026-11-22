import { apiFetch } from './client';
import { PageParams, PageResponse, toQuery } from '../types/pagination';
import {
  CreateOverrideRequest,
  PinRedZoneRequest,
  RedZone,
  RedZoneDimension,
  RedZoneEvent,
  TrafficOverride,
} from '../types/firewall';

export async function fetchOverrides(params: { includeInactive?: boolean } & PageParams = {}): Promise<PageResponse<TrafficOverride>> {
  return apiFetch<PageResponse<TrafficOverride>>(`/overrides${toQuery(params)}`);
}

export async function createOverride(payload: CreateOverrideRequest): Promise<TrafficOverride> {
  return apiFetch<TrafficOverride>('/overrides', { method: 'POST', body: JSON.stringify(payload) });
}

/** Revokes (never deletes): the row stays in the history with who revoked it. */
export async function revokeOverride(id: string): Promise<TrafficOverride> {
  return apiFetch<TrafficOverride>(`/overrides/${id}`, { method: 'DELETE' });
}

export async function fetchRedZones(limit = 100): Promise<RedZone[]> {
  return apiFetch<RedZone[]>(`/red-zones${toQuery({ limit })}`);
}

export async function fetchRedZoneHistory(params: PageParams = {}): Promise<PageResponse<RedZoneEvent>> {
  return apiFetch<PageResponse<RedZoneEvent>>(`/red-zones/history${toQuery(params)}`);
}

export async function pinRedZone(payload: PinRedZoneRequest): Promise<RedZone> {
  return apiFetch<RedZone>('/red-zones', { method: 'PUT', body: JSON.stringify(payload) });
}

/** Clears the zone and lifts any ban on the same subject. */
export async function clearRedZone(dimension: RedZoneDimension, value: string, note?: string): Promise<{ cleared: boolean }> {
  return apiFetch<{ cleared: boolean }>(`/red-zones${toQuery({ dimension, value, note })}`, { method: 'DELETE' });
}
