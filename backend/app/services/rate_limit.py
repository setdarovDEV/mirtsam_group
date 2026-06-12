"""Distributed token-bucket rate limiter on Redis.

The whole take-or-refill step runs as a single atomic Lua script, so it
is race-free across all uvicorn workers. Used for login brute-force
protection and panel registration flood control.
"""

import time

import redis.asyncio as aioredis

_LUA = """
local key      = KEYS[1]
local capacity = tonumber(ARGV[1])
local rate     = tonumber(ARGV[2])  -- tokens per second
local now      = tonumber(ARGV[3])

local data = redis.call('HMGET', key, 'tokens', 'ts')
local tokens = tonumber(data[1]) or capacity
local ts     = tonumber(data[2]) or now

tokens = math.min(capacity, tokens + (now - ts) * rate)
local allowed = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
end
redis.call('HMSET', key, 'tokens', tokens, 'ts', now)
redis.call('EXPIRE', key, math.ceil(capacity / rate) * 2)
return allowed
"""


class TokenBucket:
    def __init__(self, redis: aioredis.Redis, capacity: int, refill_per_sec: float) -> None:
        self.redis = redis
        self.capacity = capacity
        self.rate = refill_per_sec
        self._script = redis.register_script(_LUA)

    async def allow(self, key: str) -> bool:
        result = await self._script(
            keys=[f"ratelimit:{key}"], args=[self.capacity, self.rate, time.time()]
        )
        return result == 1
