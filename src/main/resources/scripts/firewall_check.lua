-- Adaptive protection state for one /v1/check, read and updated in the same round-trip as the rate limit.
--
-- KEYS: nb baseline hashes, then nd ban keys, then nd red zone hashes (one ban + zone per caller dimension)
-- ARGV[1] interval ms  ARGV[2] alpha  ARGV[3] z threshold  ARGV[4] min samples  ARGV[5] min count
-- ARGV[6] hold ms  ARGV[7] baseline ttl ms  ARGV[8] nb  ARGV[9] nd
--
-- Returns a flat list:
--   per baseline: z-score x 100 (current interval vs EWMA), anomalous (0/1), samples
--   per dimension: ban remaining ms (0 = none), ban cause code
--   per dimension: red zone level (0 none, 1 watch, 2 elevated, 3 critical), pinned (0/1)
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local interval = tonumber(ARGV[1])
local alpha = tonumber(ARGV[2])
local zmax = tonumber(ARGV[3])
local minSamples = tonumber(ARGV[4])
local minCount = tonumber(ARGV[5])
local hold = tonumber(ARGV[6])
local ttl = tonumber(ARGV[7])
local nb = tonumber(ARGV[8])
local nd = tonumber(ARGV[9])

-- Exponentially weighted mean and variance (West / Finch incremental form)
local function fold(m, v, x)
    local diff = x - m
    local incr = alpha * diff
    return m + incr, (1 - alpha) * (v + diff * incr)
end

local function spread(m, v)
    -- Floors: a Poisson-like sqrt(mean), and 1, so a perfectly flat history does not make every blip infinite
    return math.max(math.sqrt(math.max(v, 0)), math.sqrt(math.max(m, 0)), 1)
end

local out = {}
for i = 1, nb do
    local k = KEYS[i]
    local d = redis.call('HMGET', k, 'm', 'v', 'n', 'bs', 'c', 'au')
    local m = tonumber(d[1]) or 0
    local v = tonumber(d[2]) or 0
    local n = tonumber(d[3]) or 0
    local bs = tonumber(d[4])
    local c = tonumber(d[5]) or 0
    local au = tonumber(d[6]) or 0
    if not bs then
        bs = now - (now % interval)
        c = 0
    elseif now >= bs + interval then
        local elapsed = math.floor((now - bs) / interval)
        local x = c
        -- Clamp an anomalous sample so an attack does not become the new normal
        if n >= minSamples then
            local cap = m + zmax * spread(m, v)
            if x > cap then x = cap end
        end
        if n == 0 then
            m = x
            v = 0
        else
            m, v = fold(m, v, x)
        end
        n = n + 1
        -- Intervals with no traffic at all count as zero (bounded so a long idle gap stays cheap)
        local empties = math.min(elapsed - 1, 60)
        for _ = 1, empties do
            m, v = fold(m, v, 0)
            n = n + 1
        end
        bs = bs + elapsed * interval
        c = 0
    end
    c = c + 1
    local z = (c - m) / spread(m, v)
    if n >= minSamples and c >= minCount and z >= zmax then
        au = now + hold
    end
    redis.call('HSET', k, 'm', m, 'v', v, 'n', n, 'bs', bs, 'c', c, 'au', au)
    redis.call('PEXPIRE', k, ttl)
    out[#out + 1] = math.floor(z * 100)
    out[#out + 1] = (au > now) and 1 or 0
    out[#out + 1] = n
end

for i = 1, nd do
    local k = KEYS[nb + i]
    local remaining = redis.call('PTTL', k)
    if remaining and remaining > 0 then
        out[#out + 1] = remaining
        out[#out + 1] = tonumber(redis.call('GET', k)) or 1
    else
        out[#out + 1] = 0
        out[#out + 1] = 0
    end
end

for i = 1, nd do
    local k = KEYS[nb + nd + i]
    local z = redis.call('HMGET', k, 'level', 'pinned')
    out[#out + 1] = tonumber(z[1]) or 0
    out[#out + 1] = tonumber(z[2]) or 0
end

return out
