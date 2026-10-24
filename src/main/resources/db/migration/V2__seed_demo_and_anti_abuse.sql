-- V2__seed_demo_and_anti_abuse.sql
-- Flyway migration script for anti-abuse device fingerprints and pre-seeded system demo policies

-- 1. Add registration fingerprint column and index to customers
ALTER TABLE customers ADD COLUMN IF NOT EXISTS registration_fingerprint VARCHAR(255);
CREATE INDEX IF NOT EXISTS idx_customers_reg_fingerprint ON customers(registration_fingerprint);

-- 2. Seed System Demo Customer & Project
INSERT INTO customers (id, name, email, password, status, registration_fingerprint)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    'System Demo',
    'demo@system.limitzz.internal',
    '$2a$10$DEMO_SYSTEM_NON_LOGIN_ACCOUNT_DUMMY_HASH_ONLY',
    'ACTIVE',
    'system-demo-reserved-fingerprint'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO projects (id, customer_id, name, description, status)
VALUES (
    '00000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000001',
    'Demo Project',
    'Pre-seeded showcase policies for instant playground testing',
    'ACTIVE'
) ON CONFLICT (id) DO NOTHING;

-- 3. Seed Pre-configured Demo Policies
INSERT INTO rate_limit_policies (id, project_id, name, endpoint, algorithm_type, algorithm_config, key_strategy, fail_mode, status)
VALUES (
    '00000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000002',
    'Demo Token Bucket',
    '/demo/token-bucket',
    'TOKEN_BUCKET',
    '{"capacity": 20, "refillRate": 5, "refillIntervalMs": 1000, "ttlMs": 60000}'::jsonb,
    '{"@type": "COMPOSITE", "fields": ["USER", "IP"]}'::jsonb,
    'FAIL_CLOSED',
    'ACTIVE'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO rate_limit_policies (id, project_id, name, endpoint, algorithm_type, algorithm_config, key_strategy, fail_mode, status)
VALUES (
    '00000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000002',
    'Demo Anchored Window',
    '/demo/anchored-window',
    'ANCHORED_WINDOW',
    '{"limit": 50, "windowMs": 60000}'::jsonb,
    '{"@type": "COMPOSITE", "fields": ["IP"]}'::jsonb,
    'FAIL_CLOSED',
    'ACTIVE'
) ON CONFLICT (id) DO NOTHING;
