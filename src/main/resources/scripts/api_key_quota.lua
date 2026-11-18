-- Plan quota bookkeeping for one API key check, in one round-trip.
-- Replaces four separate commands (HGET pending, INCR daily, HINCRBY usage, HSET last-used).
--
-- KEYS[1] usage buffer hash (pending lifetime usage per key id, flushed to PostgreSQL by the scheduler)
-- KEYS[2] last-used hash (epoch ms per key id)
-- KEYS[3] daily counter for this key and UTC day
-- ARGV[1] key id   ARGV[2] usage already persisted in PostgreSQL   ARGV[3] lifetime quota
-- ARGV[4] daily quota   ARGV[5] daily counter TTL in seconds   ARGV[6] now (epoch ms)
--
-- Returns { status, pendingUsage, dailyCount } with status 0 = allowed, 1 = lifetime exhausted,
-- 2 = daily exhausted. Same order of checks as before: lifetime first (nothing counted), then the
-- daily counter (counted even when exhausted), then usage is recorded only for allowed checks.

local keyId = ARGV[1]
local persisted = tonumber(ARGV[2])
local lifetimeQuota = tonumber(ARGV[3])
local dailyQuota = tonumber(ARGV[4])

local pending = tonumber(redis.call('HGET', KEYS[1], keyId) or '0')
if persisted + pending >= lifetimeQuota then
    return { 1, pending, 0 }
end

local daily = redis.call('INCR', KEYS[3])
if daily == 1 then
    redis.call('EXPIRE', KEYS[3], tonumber(ARGV[5]))
end
if daily > dailyQuota then
    return { 2, pending, daily }
end

redis.call('HINCRBY', KEYS[1], keyId, 1)
redis.call('HSET', KEYS[2], keyId, ARGV[6])
return { 0, pending + 1, daily }
