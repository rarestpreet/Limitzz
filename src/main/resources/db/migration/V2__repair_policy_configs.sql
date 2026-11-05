-- =============================================================================
-- V2: repair rate_limit_policies rows whose JSON configs the backend cannot read
--
-- Rows written by older schemas can hold an algorithm_config or key_strategy that does not map to
-- any known type. A single such row made every policy listing that contained it fail with HTTP 500.
-- Broken rows are rebuilt from their valid fields plus safe defaults and set to INACTIVE, so they stop
-- enforcing a guessed limit and show up in the console for the owner to review.
-- A token bucket missing only ttlMs is completed in place and keeps its status.
-- Casts to jsonb keep the script valid on databases where these columns were created as text.
-- =============================================================================

-- Token bucket: missing ttlMs only (still readable, just incomplete)
UPDATE rate_limit_policies
SET algorithm_config = algorithm_config::jsonb || '{"ttlMs": 60000}'::jsonb,
    updated_at = CURRENT_TIMESTAMP
WHERE algorithm_type = 'TOKEN_BUCKET'
  AND jsonb_typeof(algorithm_config::jsonb) = 'object'
  AND NOT (algorithm_config::jsonb ? 'ttlMs');

-- Token bucket: unreadable or invalid configs
WITH src AS (
    SELECT id,
           CASE WHEN jsonb_typeof(algorithm_config::jsonb) = 'object' THEN algorithm_config::jsonb ELSE '{}'::jsonb END AS c
    FROM rate_limit_policies
    WHERE algorithm_type = 'TOKEN_BUCKET'
),
bad AS (
    SELECT id, c FROM src
    -- COALESCE: a missing key makes the comparison NULL, and NOT NULL would skip the row
    WHERE NOT COALESCE((
        jsonb_typeof(c -> 'capacity') = 'number' AND (c ->> 'capacity')::numeric > 0
        AND jsonb_typeof(c -> 'refillRate') = 'number' AND (c ->> 'refillRate')::numeric > 0
        AND jsonb_typeof(c -> 'refillIntervalMs') = 'number' AND (c ->> 'refillIntervalMs')::numeric > 0
        AND jsonb_typeof(c -> 'ttlMs') = 'number' AND (c ->> 'ttlMs')::numeric > 0
        AND (c - ARRAY['capacity', 'refillRate', 'refillIntervalMs', 'ttlMs']) = '{}'::jsonb
    ), false)
)
UPDATE rate_limit_policies p
SET algorithm_config = jsonb_build_object(
        'capacity', CASE WHEN jsonb_typeof(b.c -> 'capacity') = 'number' AND (b.c ->> 'capacity')::numeric > 0
                         THEN b.c -> 'capacity' ELSE '10'::jsonb END,
        'refillRate', CASE WHEN jsonb_typeof(b.c -> 'refillRate') = 'number' AND (b.c ->> 'refillRate')::numeric > 0
                           THEN b.c -> 'refillRate' ELSE '1'::jsonb END,
        'refillIntervalMs', CASE WHEN jsonb_typeof(b.c -> 'refillIntervalMs') = 'number' AND (b.c ->> 'refillIntervalMs')::numeric > 0
                                 THEN b.c -> 'refillIntervalMs' ELSE '1000'::jsonb END,
        'ttlMs', CASE WHEN jsonb_typeof(b.c -> 'ttlMs') = 'number' AND (b.c ->> 'ttlMs')::numeric > 0
                      THEN b.c -> 'ttlMs' ELSE '60000'::jsonb END),
    status = CASE WHEN p.status = 'TERMINATED' THEN p.status ELSE 'INACTIVE' END,
    updated_at = CURRENT_TIMESTAMP
FROM bad b
WHERE p.id = b.id;

-- Anchored window: unreadable or invalid configs
WITH src AS (
    SELECT id,
           CASE WHEN jsonb_typeof(algorithm_config::jsonb) = 'object' THEN algorithm_config::jsonb ELSE '{}'::jsonb END AS c
    FROM rate_limit_policies
    WHERE algorithm_type = 'ANCHORED_WINDOW'
),
bad AS (
    SELECT id, c FROM src
    WHERE NOT COALESCE((
        jsonb_typeof(c -> 'limit') = 'number' AND (c ->> 'limit')::numeric > 0
        AND jsonb_typeof(c -> 'windowMs') = 'number' AND (c ->> 'windowMs')::numeric > 0
        AND (c - ARRAY['limit', 'windowMs']) = '{}'::jsonb
    ), false)
)
UPDATE rate_limit_policies p
SET algorithm_config = jsonb_build_object(
        'limit', CASE WHEN jsonb_typeof(b.c -> 'limit') = 'number' AND (b.c ->> 'limit')::numeric > 0
                      THEN b.c -> 'limit' ELSE '100'::jsonb END,
        'windowMs', CASE WHEN jsonb_typeof(b.c -> 'windowMs') = 'number' AND (b.c ->> 'windowMs')::numeric > 0
                         THEN b.c -> 'windowMs' ELSE '60000'::jsonb END),
    status = CASE WHEN p.status = 'TERMINATED' THEN p.status ELSE 'INACTIVE' END,
    updated_at = CURRENT_TIMESTAMP
FROM bad b
WHERE p.id = b.id;

-- Key strategy: legacy "@type" discriminator (same normalisation as V1, for rows written after it)
UPDATE rate_limit_policies
SET key_strategy = (key_strategy::jsonb - '@type') || jsonb_build_object('type', key_strategy::jsonb ->> '@type'),
    updated_at = CURRENT_TIMESTAMP
WHERE jsonb_typeof(key_strategy::jsonb) = 'object'
  AND key_strategy::jsonb ? '@type'
  AND NOT (key_strategy::jsonb ? 'type');

-- Key strategy: missing or unknown type falls back to per-IP counting and the policy is deactivated
UPDATE rate_limit_policies
SET key_strategy = '{"type": "IP"}'::jsonb,
    status = CASE WHEN status = 'TERMINATED' THEN status ELSE 'INACTIVE' END,
    updated_at = CURRENT_TIMESTAMP
WHERE jsonb_typeof(key_strategy::jsonb) IS DISTINCT FROM 'object'
   OR COALESCE(key_strategy::jsonb ->> 'type', '') NOT IN
      ('USER', 'USER_ID', 'IP', 'ENDPOINT', 'API_NAME', 'COMPOSITE', 'CUSTOM');
