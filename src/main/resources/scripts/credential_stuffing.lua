-- Login outcomes per IP or device in a window (A5).
-- KEYS[1] counters hash (attempts, failures)  KEYS[2] HyperLogLog of hashed usernames
-- ARGV[1] window ms  ARGV[2] failure (0/1)  ARGV[3] hashed username ('' when unknown)
-- Returns {attempts, failures, distinct usernames}
local window = tonumber(ARGV[1])
local attempts = redis.call('HINCRBY', KEYS[1], 'attempts', 1)
local failures = tonumber(redis.call('HGET', KEYS[1], 'failures')) or 0
if ARGV[2] == '1' then
    failures = redis.call('HINCRBY', KEYS[1], 'failures', 1)
end
if attempts == 1 then
    redis.call('PEXPIRE', KEYS[1], window)
end
if ARGV[3] ~= '' then
    redis.call('PFADD', KEYS[2], ARGV[3])
    if redis.call('PTTL', KEYS[2]) < 0 then
        redis.call('PEXPIRE', KEYS[2], window)
    end
end
local distinct = redis.call('PFCOUNT', KEYS[2])
return { attempts, failures, distinct }
