-- Counts reported outcomes in a window (A6 404 ratio).
-- KEYS[1] counters hash  ARGV[1] window ms  ARGV[2] miss (0/1)
-- Returns {total, misses}
local total = redis.call('HINCRBY', KEYS[1], 'total', 1)
local misses = tonumber(redis.call('HGET', KEYS[1], 'misses')) or 0
if ARGV[2] == '1' then
    misses = redis.call('HINCRBY', KEYS[1], 'misses', 1)
end
if total == 1 then
    redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return { total, misses }
