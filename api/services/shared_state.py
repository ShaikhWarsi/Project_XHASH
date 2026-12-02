from __future__ import annotations

import json
import logging
import os
from typing import Any

logger = logging.getLogger(__name__)


class SharedStateBackend:
    """Multi-worker state & pub/sub backend using Redis when REDIS_URL is set, with in-memory fallback."""

    def __init__(self) -> None:
        self._memory: dict[str, str] = {}
        self._redis: Any = None
        self._redis_url = os.environ.get("REDIS_URL", "").strip()

    async def _get_redis(self) -> Any:
        if not self._redis_url:
            return None
        if self._redis is None:
            try:
                import redis.asyncio as aioredis
                self._redis = aioredis.from_url(self._redis_url, decode_responses=True)
            except Exception as exc:
                logger.warning("Redis unavailable (%s); falling back to in-memory shared_state", exc)
                self._redis_url = ""
                return None
        return self._redis

    async def get_json(self, key: str, default: Any = None) -> Any:
        r = await self._get_redis()
        if r is not None:
            try:
                raw = await r.get(key)
                return json.loads(raw) if raw is not None else default
            except Exception as exc:
                logger.warning("Redis get failed for %s: %s", key, exc)
        raw = self._memory.get(key)
        return json.loads(raw) if raw is not None else default

    async def set_json(self, key: str, value: Any, ttl_seconds: int | None = None) -> None:
        encoded = json.dumps(value, default=str)
        self._memory[key] = encoded
        r = await self._get_redis()
        if r is not None:
            try:
                await r.set(key, encoded, ex=ttl_seconds)
            except Exception as exc:
                logger.warning("Redis set failed for %s: %s", key, exc)

    async def delete_key(self, key: str) -> None:
        self._memory.pop(key, None)
        r = await self._get_redis()
        if r is not None:
            try:
                await r.delete(key)
            except Exception as exc:
                logger.warning("Redis delete failed for %s: %s", key, exc)

    async def publish(self, channel: str, payload: Any) -> int:
        r = await self._get_redis()
        if r is not None:
            try:
                return int(await r.publish(channel, json.dumps(payload, default=str)))
            except Exception as exc:
                logger.warning("Redis publish failed for %s: %s", channel, exc)
        return 0


shared_state = SharedStateBackend()
