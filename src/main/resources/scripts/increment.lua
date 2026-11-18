-- Increment a counter and return the new value (used to pipeline the guest demo quota with the
-- rate-limit script in one round-trip). KEYS[1] counter key.
return redis.call('INCR', KEYS[1])
