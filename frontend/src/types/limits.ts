/** GET /limits: plan limits the backend enforces (public, read-only). */
export interface PlanLimits {
  maxActiveKeys: number;
  dailyChecksPerKey: number;
  lifetimeChecksPerKey: number;
  /** Free checks per device in the no-account test console. */
  guestLifetimeChecks: number;
}

/** Shown until GET /limits answers, or if it fails. Mirrors the backend defaults. */
export const DEFAULT_PLAN_LIMITS: PlanLimits = {
  maxActiveKeys: 2,
  dailyChecksPerKey: 2000,
  lifetimeChecksPerKey: 10000,
  guestLifetimeChecks: 1000,
};
