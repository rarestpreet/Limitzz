-- Adds a finding to a red zone (A7) and returns the level before and after.
-- KEYS[1] zone hash  KEYS[2] tenant index (sorted set, score = last seen ms)
-- ARGV[1] reason  ARGV[2] points  ARGV[3] ttl ms  ARGV[4] elevated score  ARGV[5] critical score
-- ARGV[6] max zones per tenant
-- Levels: 0 none, 1 watch, 2 elevated, 3 critical. A pinned zone keeps its level (findings are still recorded).
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local z = redis.call('HMGET', KEYS[1], 'level', 'pinned', 'score', 'expiresAt')
local before = tonumber(z[1]) or 0
local pinned = tonumber(z[2]) or 0
local score = (tonumber(z[3]) or 0) + tonumber(ARGV[2])
local level = 1
if score >= tonumber(ARGV[5]) then
    level = 3
elseif score >= tonumber(ARGV[4]) then
    level = 2
end
if pinned == 1 then
    level = before
elseif level < before then
    level = before
end
-- A pin keeps its own expiry (0 = until an operator clears it) when that is later than the finding's
local expiresAt = now + tonumber(ARGV[3])
local stored = tonumber(z[4])
if pinned == 1 and stored then
    if stored == 0 then
        expiresAt = 0
    elseif stored > expiresAt then
        expiresAt = stored
    end
end
redis.call('HSET', KEYS[1], 'level', level, 'score', score, 'lastSeen', now, 'expiresAt', expiresAt)
redis.call('HSETNX', KEYS[1], 'firstSeen', now)
redis.call('HSETNX', KEYS[1], 'pinned', 0)
redis.call('HINCRBY', KEYS[1], 'reason:' .. ARGV[1], 1)
if expiresAt > 0 then
    redis.call('PEXPIREAT', KEYS[1], expiresAt)
else
    redis.call('PERSIST', KEYS[1])
end
redis.call('ZADD', KEYS[2], now, KEYS[1])
redis.call('ZREMRANGEBYRANK', KEYS[2], 0, -(tonumber(ARGV[6]) + 1))
return { before, level }
