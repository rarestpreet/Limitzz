-- =============================================================================
-- V7: SDK management (roadmap section 4, D0)
--  * API key scopes: CHECK (today's behaviour, default) and MANAGE (projects and policies by API key)
--  * who created projects and policies, and through which channel (CONSOLE, API, AUTO)
--  * race-safe policy creation: one live (non-terminated) policy per project and endpoint
-- =============================================================================

ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS scopes VARCHAR(64) NOT NULL DEFAULT 'CHECK';

ALTER TABLE projects ADD COLUMN IF NOT EXISTS created_by VARCHAR(255);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS created_via VARCHAR(10) NOT NULL DEFAULT 'CONSOLE';

ALTER TABLE rate_limit_policies ADD COLUMN IF NOT EXISTS created_by VARCHAR(255);
ALTER TABLE rate_limit_policies ADD COLUMN IF NOT EXISTS created_via VARCHAR(10) NOT NULL DEFAULT 'CONSOLE';

-- Duplicate live policies for the same project and endpoint (possible before this migration, because the rule
-- was enforced in application code only): keep the active, most recently updated one, terminate the rest.
DO $$
DECLARE
    merged INTEGER;
BEGIN
    WITH ranked AS (
        SELECT id,
               ROW_NUMBER() OVER (
                   PARTITION BY project_id, endpoint
                   ORDER BY (status = 'ACTIVE') DESC, updated_at DESC, created_at DESC
               ) AS rn
        FROM rate_limit_policies
        WHERE status <> 'TERMINATED'
    )
    UPDATE rate_limit_policies p
    SET status = 'TERMINATED', updated_at = NOW()
    FROM ranked r
    WHERE p.id = r.id AND r.rn > 1;
    GET DIAGNOSTICS merged = ROW_COUNT;
    RAISE NOTICE 'V7: terminated % duplicate live policies (same project and endpoint)', merged;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uk_policies_project_endpoint_live
    ON rate_limit_policies (project_id, endpoint)
    WHERE status <> 'TERMINATED';
