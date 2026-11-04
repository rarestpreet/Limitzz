-- =============================================================================
-- V1__initial_schema.sql
-- Baseline Schema & Seed Data for Limitzz (Rate Limiter as a Service)
-- =============================================================================

-- 1. Customers Table
CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    status VARCHAR(30) NOT NULL,
    registration_fingerprint VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email);
CREATE INDEX IF NOT EXISTS idx_customers_reg_fingerprint ON customers(registration_fingerprint);

-- 2. Projects Table
CREATE TABLE IF NOT EXISTS projects (
    id UUID PRIMARY KEY,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    status VARCHAR(30) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_projects_customer_id_name UNIQUE (customer_id, name)
);

CREATE INDEX IF NOT EXISTS idx_projects_customer_id ON projects(customer_id);

-- 3. API Keys Table
CREATE TABLE IF NOT EXISTS api_keys (
    id UUID PRIMARY KEY,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    prefix VARCHAR(64) NOT NULL UNIQUE,
    key_hash VARCHAR(255) NOT NULL UNIQUE,
    usage BIGINT NOT NULL DEFAULT 0,
    status VARCHAR(30) NOT NULL,
    expires_at TIMESTAMPTZ,
    allowed_ips VARCHAR(500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_api_keys_customer_id ON api_keys(customer_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_prefix ON api_keys(prefix);
CREATE INDEX IF NOT EXISTS idx_api_keys_key_hash ON api_keys(key_hash);

-- 4. Rate Limit Policies Table
CREATE TABLE IF NOT EXISTS rate_limit_policies (
    id UUID PRIMARY KEY,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    endpoint VARCHAR(500) NOT NULL,
    algorithm_type VARCHAR(40) NOT NULL,
    algorithm_config JSONB NOT NULL,
    key_strategy JSONB NOT NULL,
    fail_mode VARCHAR(20) NOT NULL,
    status VARCHAR(30) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_rate_limit_policies_project_id_name UNIQUE (project_id, name)
);

CREATE INDEX IF NOT EXISTS idx_policy_endpoint_status ON rate_limit_policies(endpoint, status);
CREATE INDEX IF NOT EXISTS idx_policy_project_id ON rate_limit_policies(project_id);

-- =============================================================================
-- 5. Seed Data: System Demo Showcase Customer, Project & Policies
-- =============================================================================

-- System Demo Customer
INSERT INTO customers (id, name, email, password, status, registration_fingerprint, created_at, updated_at)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    'System Demo',
    'demo@system.limitzz.internal',
    '$2a$10$DEMO_SYSTEM_NON_LOGIN_ACCOUNT_DUMMY_HASH_ONLY',
    'ACTIVE',
    'system-demo-reserved-fingerprint',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
) ON CONFLICT (id) DO NOTHING;

-- Demo Project
INSERT INTO projects (id, customer_id, name, status, created_at, updated_at)
VALUES (
    '00000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000001',
    'Demo Project',
    'ACTIVE',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
) ON CONFLICT (id) DO NOTHING;

-- Demo Token Bucket Policy
INSERT INTO rate_limit_policies (id, project_id, name, endpoint, algorithm_type, algorithm_config, key_strategy, fail_mode, status, created_at, updated_at)
VALUES (
    '00000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000002',
    'Demo Token Bucket',
    '/demo/token-bucket',
    'TOKEN_BUCKET',
    '{"capacity": 20, "refillRate": 5, "refillIntervalMs": 1000, "ttlMs": 60000}'::jsonb,
    '{"type": "COMPOSITE", "fields": ["USER", "IP"]}'::jsonb,
    'FAIL_CLOSED',
    'ACTIVE',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
) ON CONFLICT (id) DO NOTHING;

-- Demo Anchored Window Policy
INSERT INTO rate_limit_policies (id, project_id, name, endpoint, algorithm_type, algorithm_config, key_strategy, fail_mode, status, created_at, updated_at)
VALUES (
    '00000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000002',
    'Demo Anchored Window',
    '/demo/anchored-window',
    'ANCHORED_WINDOW',
    '{"limit": 50, "windowMs": 60000}'::jsonb,
    '{"type": "COMPOSITE", "fields": ["IP"]}'::jsonb,
    'FAIL_CLOSED',
    'ACTIVE',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
) ON CONFLICT (id) DO NOTHING;

-- Normalize any existing legacy rows that stored @type instead of type
UPDATE rate_limit_policies
SET key_strategy = (key_strategy - '@type') || jsonb_build_object('type', key_strategy->>'@type')
WHERE key_strategy ? '@type';
