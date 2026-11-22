-- Operator pin of a red zone (A7): fixes the level until the expiry (0 = until cleared).
-- KEYS[1] zone hash  KEYS[2] tenant index
-- ARGV[1] level  ARGV[2] expiresAt ms (0 = no expiry)  ARGV[3] max zones per tenant
-- Returns the level before the pin.
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local before = tonumber(redis.call('HGET', KEYS[1], 'level')) or 0
local expiresAt = tonumber(ARGV[2])
redis.call('HSET', KEYS[1], 'level', tonumber(ARGV[1]), 'pinned', 1, 'lastSeen', now, 'expiresAt', expiresAt)
redis.call('HSETNX', KEYS[1], 'firstSeen', now)
redis.call('HSETNX', KEYS[1], 'score', 0)
redis.call('HINCRBY', KEYS[1], 'reason:OPERATOR_PIN', 1)
if expiresAt > 0 then
    redis.call('PEXPIREAT', KEYS[1], expiresAt)
else
    redis.call('PERSIST', KEYS[1])
end
redis.call('ZADD', KEYS[2], now, KEYS[1])
redis.call('ZREMRANGEBYRANK', KEYS[2], 0, -(tonumber(ARGV[3]) + 1))
return before
