-- =============================================================================
-- V4: operator overrides (allow / deny lists with expiry), checked before any detector on /v1/check
--
-- Rows are never deleted: revoking sets revoked_at / revoked_by, so the table doubles as the audit trail.
-- =============================================================================

CREATE TABLE IF NOT EXISTS traffic_overrides (
    id UUID PRIMARY KEY,
    customer_id UUID NOT NULL REFERENCES customers(id),
    type VARCHAR(10) NOT NULL,
    dimension VARCHAR(20) NOT NULL,
    value VARCHAR(255) NOT NULL,
    reason VARCHAR(500),
    expires_at TIMESTAMP WITH TIME ZONE,
    created_by VARCHAR(255) NOT NULL,
    revoked_at TIMESTAMP WITH TIME ZONE,
    revoked_by VARCHAR(255),
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_traffic_overrides_customer_active ON traffic_overrides(customer_id) WHERE revoked_at IS NULL;
