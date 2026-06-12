import asyncio
import logging
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.core.security import decode_token, verify_device_secret
from app.db.session import async_session_factory
from app.models import Panel, PanelEventType, PanelLog, PanelStatus
from app.services.geoip import client_ip, update_panel_geo, update_panel_gps
from app.services.playlist_resolver import push_content_to_panel
from app.services.ws_manager import manager

logger = logging.getLogger(__name__)
router = APIRouter()


async def _set_panel_status(
    device_id: str, status: PanelStatus, event: PanelEventType, message: str, ip: str | None = None
) -> uuid.UUID | None:
    async with async_session_factory() as db:
        panel = (await db.execute(select(Panel).where(Panel.device_id == device_id))).scalar_one_or_none()
        if panel is None:
            return None
        panel.status = status
        panel.last_ping = datetime.now(timezone.utc)
        geo_stale = False
        if ip:
            geo_stale = panel.ip_address != ip or panel.geo_lat is None
            panel.ip_address = ip
        db.add(PanelLog(panel_id=panel.id, event_type=event, message=message))
        await db.commit()
        if geo_stale:
            asyncio.create_task(update_panel_geo(panel.id, ip))
        return panel.id


@router.websocket("/ws/panel/{device_id}")
async def panel_ws(ws: WebSocket, device_id: str, secret: str = Query(default="")):
    if not verify_device_secret(device_id, secret):
        await ws.close(code=4401, reason="invalid device secret")
        return

    async with async_session_factory() as db:
        panel = (await db.execute(select(Panel).where(Panel.device_id == device_id))).scalar_one_or_none()
        if panel is None or not panel.is_registered:
            await ws.close(code=4403, reason="panel not registered")
            return

    await ws.accept()
    conn_id = await manager.connect_panel(device_id, ws)
    panel_id = await _set_panel_status(
        device_id, PanelStatus.online, PanelEventType.connected, "Panel ulandi", ip=client_ip(ws)
    )
    await manager.notify_admins("PANEL_ONLINE", {"device_id": device_id, "panel_id": str(panel_id)})

    # initial content + kiosk password push
    async with async_session_factory() as db:
        panel = (await db.execute(select(Panel).where(Panel.device_id == device_id))).scalar_one()
        from app.models import Setting
        from app.core.security import hash_kiosk_password
        from app.core.config import settings as app_settings
        row = await db.get(Setting, "kiosk_password")
        kiosk_hash = hash_kiosk_password(row.value if row else app_settings.KIOSK_MASTER_PASSWORD)
        await manager.send_to_panel(device_id, "KIOSK_PASSWORD", {"hash": kiosk_hash})
        await push_content_to_panel(db, panel)

    try:
        while True:
            msg = await ws.receive_json()
            await manager.refresh_online(device_id, conn_id)
            await _handle_panel_message(device_id, msg)
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("panel ws error: %s", device_id)
    finally:
        was_active = await manager.disconnect_panel(device_id, conn_id, ws)
        if was_active:
            pid = await _set_panel_status(device_id, PanelStatus.offline, PanelEventType.disconnected, "Panel uzildi")
            await manager.notify_admins("PANEL_OFFLINE", {"device_id": device_id, "panel_id": str(pid)})


async def _handle_panel_message(device_id: str, msg: dict) -> None:
    event = msg.get("event")
    payload = msg.get("payload") or {}

    async with async_session_factory() as db:
        panel = (await db.execute(select(Panel).where(Panel.device_id == device_id))).scalar_one_or_none()
        if panel is None:
            return
        panel.last_ping = datetime.now(timezone.utc)
        if panel.status != PanelStatus.online:
            panel.status = PanelStatus.online
            await manager.notify_admins(
                "PANEL_ONLINE", {"device_id": device_id, "panel_id": str(panel.id)}
            )

        if event == "STATUS":
            panel.ip_address = payload.get("ip") or panel.ip_address
            panel.app_version = payload.get("app_version") or panel.app_version
        elif event == "LOCATION":
            # qurilmaning o'zi yuborgan aniq GPS/Wi-Fi koordinatasi
            try:
                lat = float(payload["lat"])
                lng = float(payload["lng"])
            except (KeyError, TypeError, ValueError):
                lat = lng = None
            if lat is not None and -90 <= lat <= 90 and -180 <= lng <= 180:
                acc = payload.get("accuracy")
                accuracy = float(acc) if isinstance(acc, (int, float)) else None
                asyncio.create_task(update_panel_gps(panel.id, lat, lng, accuracy))
        elif event == "MEDIA_STARTED":
            media_id = payload.get("media_id")
            try:
                panel.current_media_id = uuid.UUID(media_id) if media_id else None
            except ValueError:
                pass
            await manager.notify_admins(
                "PANEL_MEDIA", {"device_id": device_id, "panel_id": str(panel.id), "media_id": media_id}
            )
        elif event == "ERROR":
            db.add(
                PanelLog(
                    panel_id=panel.id,
                    event_type=PanelEventType.error,
                    message=payload.get("message"),
                    meta={"code": payload.get("code")},
                )
            )
            await manager.notify_admins(
                "PANEL_ERROR", {"device_id": device_id, "panel_id": str(panel.id), **payload}
            )
        # PONG just refreshes last_ping above
        await db.commit()


@router.websocket("/ws/admin")
async def admin_ws(ws: WebSocket, token: str = Query(default="")):
    payload = decode_token(token, "access")
    if payload is None:
        await ws.close(code=4401, reason="invalid token")
        return
    await ws.accept()
    manager.connect_admin(ws)
    try:
        while True:
            await ws.receive_text()  # admin socket is push-only; ignore client chatter
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect_admin(ws)
