-- =============================================================================
-- V3: per-policy and per-tenant protection settings
--
-- rate_limit_policies.protection: sensitive-route category override, guard allowance override and
--   per-signal rollout modes (off | shadow | enforce) for this policy.
-- customers.protection: per-signal rollout modes applied to all of the tenant's policies.
-- Both are optional; NULL means "use the defaults", so existing rows keep their current behaviour.
-- =============================================================================

ALTER TABLE rate_limit_policies ADD COLUMN IF NOT EXISTS protection JSONB;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS protection JSONB;
