-- Records one watchlist observation.
-- KEYS[1] entry hash  KEYS[2] index sorted set (member = entry key, score = last seen ms)
-- ARGV[1] reason  ARGV[2] now ms  ARGV[3] entry TTL ms  ARGV[4] max entries kept in the index
-- Returns 1 when the entry is new (first observation), 0 otherwise.
local isNew = redis.call('EXISTS', KEYS[1]) == 0
redis.call('HINCRBY', KEYS[1], 'count', 1)
redis.call('HINCRBY', KEYS[1], 'reason:' .. ARGV[1], 1)
redis.call('HSETNX', KEYS[1], 'firstSeen', ARGV[2])
redis.call('HSET', KEYS[1], 'lastSeen', ARGV[2])
redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[3]))
redis.call('ZADD', KEYS[2], tonumber(ARGV[2]), KEYS[1])
-- Bound memory: drop index entries older than the TTL and keep only the newest N
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', tonumber(ARGV[2]) - tonumber(ARGV[3]))
redis.call('ZREMRANGEBYRANK', KEYS[2], 0, -(tonumber(ARGV[4]) + 1))
if isNew then return 1 else return 0 end
