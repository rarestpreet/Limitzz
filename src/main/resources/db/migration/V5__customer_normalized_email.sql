-- =============================================================================
-- V5: canonical email for alias detection at sign-up (I6)
-- Lower case, "+tag" removed; for Gmail also dots removed and googlemail.com mapped to gmail.com.
-- Must match EmailDomainServiceImpl.normalize.
-- =============================================================================

ALTER TABLE customers ADD COLUMN IF NOT EXISTS normalized_email VARCHAR(255);

UPDATE customers
SET normalized_email = CASE
        WHEN split_part(lower(email), '@', 2) IN ('gmail.com', 'googlemail.com')
            THEN replace(split_part(split_part(lower(email), '@', 1), '+', 1), '.', '') || '@gmail.com'
        ELSE split_part(split_part(lower(email), '@', 1), '+', 1) || '@' || split_part(lower(email), '@', 2)
    END
WHERE normalized_email IS NULL AND position('@' in email) > 0;

CREATE INDEX IF NOT EXISTS idx_customers_normalized_email ON customers(normalized_email);
