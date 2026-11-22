/** GET /limits: plan limits the backend enforces (public, read-only). */
export interface PlanLimits {
  maxActiveKeys: number;
  dailyChecksPerKey: number;
  lifetimeChecksPerKey: number;
  /** Free checks per device in the no-account test console. */
  guestLifetimeChecks: number;
  /** Projects an account may have. */
  maxProjects?: number;
  /** Policies an account may have across all projects. */
  maxPolicies?: number;
}

/** Shown until GET /limits answers, or if it fails. Mirrors the backend defaults. */
export const DEFAULT_PLAN_LIMITS: PlanLimits = {
  maxActiveKeys: 2,
  dailyChecksPerKey: 2000,
  lifetimeChecksPerKey: 10000,
  guestLifetimeChecks: 1000,
};
