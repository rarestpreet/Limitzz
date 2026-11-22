-- Enumeration signals per caller and route (A6), from the concrete path sent with /v1/check.
-- KEYS[1] state hash (last id, run, total)  KEYS[2] HyperLogLog of hashed paths
-- ARGV[1] window ms  ARGV[2] numeric id from the path (-1 when none)  ARGV[3] max step  ARGV[4] hashed path
-- Returns {sequential run, distinct paths, requests in window}
local window = tonumber(ARGV[1])
local id = tonumber(ARGV[2])
local maxStep = tonumber(ARGV[3])
local s = redis.call('HMGET', KEYS[1], 'last', 'run')
local last = tonumber(s[1])
local run = tonumber(s[2]) or 0
if id >= 0 then
    if last then
        local step = math.abs(id - last)
        if step >= 1 and step <= maxStep then
            run = run + 1
        elseif step ~= 0 then
            -- One random jump does not erase a long walk, but a browsing pattern keeps it near zero
            run = math.floor(run / 2)
        end
    end
    redis.call('HSET', KEYS[1], 'last', id, 'run', run)
end
local total = redis.call('HINCRBY', KEYS[1], 'total', 1)
if total == 1 or redis.call('PTTL', KEYS[1]) < 0 then
    redis.call('PEXPIRE', KEYS[1], window)
end
redis.call('PFADD', KEYS[2], ARGV[4])
if redis.call('PTTL', KEYS[2]) < 0 then
    redis.call('PEXPIRE', KEYS[2], window)
end
return { run, redis.call('PFCOUNT', KEYS[2]), total }
