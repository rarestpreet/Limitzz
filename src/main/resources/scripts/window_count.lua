-- Fixed-window counter: increments KEYS[1] and starts its window on the first hit.
-- ARGV[1] window length in ms. Returns { count, remaining window ms }.
local count = redis.call('INCR', KEYS[1])
if count == 1 then
    redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return { count, redis.call('PTTL', KEYS[1]) }
