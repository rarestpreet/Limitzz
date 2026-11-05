import { useEffect, useState } from 'react';
import { fetchPlanLimits } from '../api/limits';
import { DEFAULT_PLAN_LIMITS, PlanLimits } from '../types/limits';

// One request per page load, shared by every component that shows a limit
let cached: PlanLimits | null = null;
let inflight: Promise<PlanLimits> | null = null;

function load(): Promise<PlanLimits> {
  if (!inflight) {
    inflight = fetchPlanLimits()
      .then(limits => (cached = limits))
      .catch(() => {
        inflight = null; // retry on the next mount
        return DEFAULT_PLAN_LIMITS;
      });
  }
  return inflight;
}

/** Plan limits from the backend; the documented defaults until (or unless) the call succeeds. */
export function usePlanLimits(): PlanLimits {
  const [limits, setLimits] = useState<PlanLimits>(cached ?? DEFAULT_PLAN_LIMITS);

  useEffect(() => {
    if (cached) return;
    let active = true;
    load().then(l => active && setLimits(l));
    return () => {
      active = false;
    };
  }, []);

  return limits;
}
