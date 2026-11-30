-- Authentication outcomes in a window (A5), per subject: an IP or device (members = hashed usernames), or an
-- account (members = hashed IPs, to spot one account attacked from many addresses).
-- KEYS[1] counters hash  KEYS[2] HyperLogLog of distinct members
-- ARGV[1] window ms
-- ARGV[2] outcome kind: S success, F failure, U unknown user, B bad password, L lockout, M second-factor failure,
--         R reset request
-- ARGV[3] hashed member ('' when unknown)
-- Returns {attempts, failures, distinct, unknownUsers, badPasswords, lockouts, secondFactorFailures, resets, successes}
local window = tonumber(ARGV[1])
local kind = ARGV[2]
local fields = { S = 'successes', U = 'unknown', B = 'badpw', L = 'lockouts', M = 'mfa', R = 'resets' }

local attempts = redis.call('HINCRBY', KEYS[1], 'attempts', 1)
if kind == 'F' or kind == 'U' or kind == 'B' or kind == 'L' or kind == 'M' then
    redis.call('HINCRBY', KEYS[1], 'failures', 1)
end
if fields[kind] then
    redis.call('HINCRBY', KEYS[1], fields[kind], 1)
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

local c = redis.call('HMGET', KEYS[1], 'failures', 'unknown', 'badpw', 'lockouts', 'mfa', 'resets', 'successes')
local out = { attempts, tonumber(c[1]) or 0, redis.call('PFCOUNT', KEYS[2]) }
for i = 2, 7 do
    out[#out + 1] = tonumber(c[i]) or 0
end
return out
