-- Temporary bans with exponential escalation and decay (A3).
-- KEYS[1] strike counter  KEYS[2] ban key (value = cause code)  KEYS[3] escalation hash (level, last)
-- ARGV[1] mode: 'strike' counts one refusal toward the threshold, 'ban' raises a ban now
-- ARGV[2] strike window ms  ARGV[3] strike threshold  ARGV[4] base ban ms  ARGV[5] max ban ms
-- ARGV[6] decay ms (one level forgiven per decay period without a ban)  ARGV[7] cause code
-- Returns {ban ms (0 = no ban raised), escalation level used, strikes}
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)

local strikes = 0
if ARGV[1] == 'strike' then
    strikes = redis.call('INCR', KEYS[1])
    if strikes == 1 then
        redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]))
    end
    if strikes < tonumber(ARGV[3]) then
        return { 0, 0, strikes }
    end
end

-- Already banned: keep the running ban (no escalation while it is in force)
local remaining = redis.call('PTTL', KEYS[2])
if remaining and remaining > 0 then
    return { 0, 0, strikes }
end

local decay = tonumber(ARGV[6])
local e = redis.call('HMGET', KEYS[3], 'level', 'last')
local level = tonumber(e[1]) or 0
local last = tonumber(e[2]) or now
if decay > 0 then
    level = math.max(0, level - math.floor((now - last) / decay))
end

local banMs = math.min(tonumber(ARGV[4]) * (2 ^ level), tonumber(ARGV[5]))
banMs = math.floor(banMs)
redis.call('SET', KEYS[2], ARGV[7], 'PX', banMs)
redis.call('HSET', KEYS[3], 'level', level + 1, 'last', now)
-- The escalation memory lasts as long as it can still matter
redis.call('PEXPIRE', KEYS[3], math.max(decay * (level + 2), banMs))
redis.call('DEL', KEYS[1])
return { banMs, level, strikes }
