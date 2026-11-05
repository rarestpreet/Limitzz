import { apiFetch } from './client';
import { DEFAULT_PLAN_LIMITS, PlanLimits } from '../types/limits';

function positive(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

export async function fetchPlanLimits(): Promise<PlanLimits> {
  const data = await apiFetch<Partial<PlanLimits>>('/limits');
  return {
    maxActiveKeys: positive(data?.maxActiveKeys, DEFAULT_PLAN_LIMITS.maxActiveKeys),
    dailyChecksPerKey: positive(data?.dailyChecksPerKey, DEFAULT_PLAN_LIMITS.dailyChecksPerKey),
    lifetimeChecksPerKey: positive(data?.lifetimeChecksPerKey, DEFAULT_PLAN_LIMITS.lifetimeChecksPerKey),
    guestLifetimeChecks: positive(data?.guestLifetimeChecks, DEFAULT_PLAN_LIMITS.guestLifetimeChecks),
  };
}
