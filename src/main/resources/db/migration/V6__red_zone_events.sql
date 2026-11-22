-- =============================================================================
-- V6: red zone history (A7)
--
-- The live red zone state is in Redis (fw:rz:*). Every level change and every operator action is appended
-- here for auditing; rows are never updated or deleted by the application.
-- =============================================================================

CREATE TABLE IF NOT EXISTS red_zone_events (
    id UUID PRIMARY KEY,
    customer_id UUID NOT NULL REFERENCES customers(id),
    dimension VARCHAR(20) NOT NULL,
    value VARCHAR(255) NOT NULL,
    level_before VARCHAR(10) NOT NULL,
    level_after VARCHAR(10) NOT NULL,
    reason VARCHAR(64) NOT NULL,
    source VARCHAR(10) NOT NULL,
    actor VARCHAR(255),
    note VARCHAR(500),
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_red_zone_events_customer_created ON red_zone_events(customer_id, created_at DESC);
