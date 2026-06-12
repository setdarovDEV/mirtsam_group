"""WebSocket fan-out across multiple uvicorn workers.

Each worker keeps only its own socket map; cross-worker delivery goes
through Redis Pub/Sub channels:

    signage:panel:{device_id}  -> one specific panel
    signage:panels:broadcast   -> every connected panel
    signage:admin              -> every admin monitoring socket
    signage:ctl                -> worker-to-worker control (connection takeover)

Publishing to Redis instead of looping over sockets directly is what
lets the system scale past a single process to 1000+ panels.

Online bookkeeping: every panel connection gets a unique conn_id stored
in `signage:conn:{device_id}` with a TTL, refreshed on every inbound
message. A disconnect only marks the panel offline when the Redis entry
still belongs to that exact connection — a stale "zombie" socket dying
on another worker AFTER the panel already reconnected can no longer
wipe out the new connection's online status. The TTL also self-cleans
entries after hard crashes and Redis restarts (the live connection
re-registers itself on its next message).
"""

import asyncio
import contextlib
import json
import logging
import uuid
from dataclasses import dataclass

import redis.asyncio as aioredis
from fastapi import WebSocket

from app.core.config import settings

logger = logging.getLogger(__name__)

PANEL_CHANNEL = "signage:panel:{device_id}"
BROADCAST_CHANNEL = "signage:panels:broadcast"
ADMIN_CHANNEL = "signage:admin"
CTL_CHANNEL = "signage:ctl"
CONN_KEY_PREFIX = "signage:conn:"
CONN_TTL_SECONDS = 90  # panels message every ~25s; 3 missed windows = gone
LEGACY_ONLINE_SET = "signage:online_panels"  # pre-conn_id bookkeeping, purged at startup

# DEL faqat yozuv hali ham shu ulanishga tegishli bo'lsa — kechikkan zombi
# disconnect yangi ulanishning onlaynini o'chira olmasligi uchun atomar tekshiruv.
_RELEASE_LUA = """
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
end
return 0
"""

# Yozuv yo'q bo'lsa (TTL tugagan / Redis restart) yoki bizniki bo'lsa yangilaymiz;
# boshqa (yangiroq) ulanishga tegishli bo'lsa — tegmaymiz.
_REFRESH_LUA = """
local v = redis.call('GET', KEYS[1])
if v == false or v == ARGV[1] then
    redis.call('SET', KEYS[1], ARGV[1], 'EX', tonumber(ARGV[2]))
    return 1
end
return 0
"""


@dataclass
class _PanelConn:
    conn_id: str
    ws: WebSocket


class WSManager:
    def __init__(self) -> None:
        self._panels: dict[str, _PanelConn] = {}
        self._admins: set[WebSocket] = set()
        self._redis: aioredis.Redis | None = None
        self._pubsub_redis: aioredis.Redis | None = None
        self._listener_task: asyncio.Task | None = None
        self._release_conn = None
        self._refresh_conn = None

    @property
    def redis(self) -> aioredis.Redis:
        assert self._redis is not None, "WSManager not started"
        return self._redis

    async def start(self) -> None:
        self._redis = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
        # pubsub needs its own connection with no socket timeout so listen()
        # doesn't raise TimeoutError when there are no messages for a while
        self._pubsub_redis = aioredis.from_url(
            settings.REDIS_URL, decode_responses=True, socket_timeout=None
        )
        self._release_conn = self._redis.register_script(_RELEASE_LUA)
        self._refresh_conn = self._redis.register_script(_REFRESH_LUA)
        with contextlib.suppress(Exception):
            await self._redis.delete(LEGACY_ONLINE_SET)
        self._listener_task = asyncio.create_task(self._listen())

    async def stop(self) -> None:
        if self._listener_task:
            self._listener_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._listener_task
        if self._redis:
            await self._redis.aclose()
        if self._pubsub_redis:
            await self._pubsub_redis.aclose()

    async def _listen(self) -> None:
        # pubsub.listen() can raise on any Redis hiccup (restart, read timeout);
        # without this outer retry loop the task dies silently and every WS
        # client in this worker stops receiving events until a process restart.
        pubsub = None
        while True:
            try:
                pubsub = self._pubsub_redis.pubsub()
                await pubsub.psubscribe("signage:*")
                async for raw in pubsub.listen():
                    if raw["type"] != "pmessage":
                        continue
                    try:
                        await self._dispatch(raw["channel"], raw["data"])
                    except Exception:  # noqa: BLE001 - listener must never die
                        logger.exception("ws dispatch failed for channel %s", raw["channel"])
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("pubsub listener crashed; reconnecting in 3s")
                await asyncio.sleep(3)
            finally:
                if pubsub is not None:
                    with contextlib.suppress(Exception):
                        await pubsub.aclose()

    async def _dispatch(self, channel: str, data: str) -> None:
        if channel == ADMIN_CHANNEL:
            await self._send_all(list(self._admins), data)
        elif channel == BROADCAST_CHANNEL:
            await self._send_all([c.ws for c in self._panels.values()], data)
        elif channel == CTL_CHANNEL:
            await self._handle_ctl(data)
        elif channel.startswith("signage:panel:"):
            device_id = channel.rsplit(":", 1)[1]
            conn = self._panels.get(device_id)
            if conn:
                await self._send_all([conn.ws], data)

    async def _handle_ctl(self, data: str) -> None:
        msg = json.loads(data)
        if msg.get("action") != "takeover":
            return
        # Qurilma boshqa workerga qayta ulandi — bizdagi eski (zombi) soketni
        # yopamiz, aks holda u nginx/ping timeoutgacha osilib turadi.
        local = self._panels.get(msg["device_id"])
        if local and local.conn_id != msg["conn_id"]:
            del self._panels[msg["device_id"]]
            with contextlib.suppress(Exception):
                await local.ws.close(code=4000, reason="replaced by new connection")

    @staticmethod
    async def _send_all(sockets: list[WebSocket], data: str) -> None:
        results = await asyncio.gather(*(ws.send_text(data) for ws in sockets), return_exceptions=True)
        for r in results:
            if isinstance(r, Exception):
                logger.debug("ws send failed: %s", r)

    # ---- local socket registry ----
    async def connect_panel(self, device_id: str, ws: WebSocket) -> str:
        """Registers the connection and returns its unique conn_id."""
        conn_id = uuid.uuid4().hex
        old = self._panels.pop(device_id, None)
        if old:
            with contextlib.suppress(Exception):
                await old.ws.close(code=4000, reason="replaced by new connection")
        self._panels[device_id] = _PanelConn(conn_id, ws)
        await self.redis.set(CONN_KEY_PREFIX + device_id, conn_id, ex=CONN_TTL_SECONDS)
        await self.redis.publish(
            CTL_CHANNEL, json.dumps({"action": "takeover", "device_id": device_id, "conn_id": conn_id})
        )
        return conn_id

    async def disconnect_panel(self, device_id: str, conn_id: str, ws: WebSocket) -> bool:
        """Returns True only if this connection still owned the online entry
        (so the caller can mark the panel offline)."""
        local = self._panels.get(device_id)
        if local and local.ws is ws:
            del self._panels[device_id]
        try:
            released = await self._release_conn(keys=[CONN_KEY_PREFIX + device_id], args=[conn_id])
        except Exception:
            logger.exception("conn release failed for %s", device_id)
            return False
        return bool(released)

    async def refresh_online(self, device_id: str, conn_id: str) -> None:
        """Called on every inbound panel message: keeps the TTL alive and
        re-creates the entry after a Redis restart or a wrongful removal."""
        with contextlib.suppress(Exception):
            await self._refresh_conn(
                keys=[CONN_KEY_PREFIX + device_id], args=[conn_id, CONN_TTL_SECONDS]
            )

    def connect_admin(self, ws: WebSocket) -> None:
        self._admins.add(ws)

    def disconnect_admin(self, ws: WebSocket) -> None:
        self._admins.discard(ws)

    # ---- publishing API (callable from any worker / celery) ----
    async def send_to_panel(self, device_id: str, event: str, payload: dict) -> None:
        await self.redis.publish(
            PANEL_CHANNEL.format(device_id=device_id), json.dumps({"event": event, "payload": payload})
        )

    async def broadcast_panels(self, event: str, payload: dict) -> None:
        await self.redis.publish(BROADCAST_CHANNEL, json.dumps({"event": event, "payload": payload}))

    async def notify_admins(self, event: str, payload: dict) -> None:
        await self.redis.publish(ADMIN_CHANNEL, json.dumps({"event": event, "payload": payload}))

    async def online_device_ids(self) -> set[str]:
        ids: set[str] = set()
        async for key in self.redis.scan_iter(match=CONN_KEY_PREFIX + "*", count=500):
            ids.add(key[len(CONN_KEY_PREFIX):])
        return ids


manager = WSManager()
