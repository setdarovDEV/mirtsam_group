import asyncio
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import require_admin, require_viewer
from app.db.session import get_db
from app.models import (
    Admin,
    Location,
    Panel,
    PanelEventType,
    PanelLog,
    PanelPlaylist,
    PanelStatus,
    Playlist,
    Setting,
)
from app.models import PanelZone
from app.schemas import (
    AssignPlaylistRequest,
    BrightnessCommand,
    PanelCommand,
    PanelLogOut,
    PanelMapOut,
    PanelOut,
    PanelPlaylistOut,
    PanelRegister,
    PanelRegisterOut,
    PanelUpdate,
    PanelZoneCreate,
    PanelZoneOut,
    PanelZoneUpdate,
    VolumeCommand,
)
from app.core.config import settings
from app.core.security import generate_device_secret, hash_kiosk_password
from app.services.geoip import client_ip, update_panel_geo
from app.services.playlist_resolver import push_content_to_panel
from app.services.rate_limit import TokenBucket
from app.services.ws_manager import manager

router = APIRouter(prefix="/panels", tags=["panels"])


async def _panel_out(panel: Panel, online_ids: set[str] | None = None) -> PanelOut:
    out = PanelOut.model_validate(panel)
    out.location_name = panel.location.name if panel.location else None
    if online_ids is not None:
        out.status = PanelStatus.online if panel.device_id in online_ids else PanelStatus.offline
    return out


async def _kiosk_password_hash(db: AsyncSession) -> str:
    row = await db.get(Setting, "kiosk_password")
    return hash_kiosk_password(row.value if row else settings.KIOSK_MASTER_PASSWORD)


@router.get("/", response_model=list[PanelOut])
async def list_panels(
    location_id: uuid.UUID | None = None,
    status_filter: PanelStatus | None = Query(default=None, alias="status"),
    search: str | None = None,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_viewer),
):
    q = select(Panel).options(selectinload(Panel.location)).order_by(Panel.created_at.desc())
    if location_id:
        q = q.where(Panel.location_id == location_id)
    if status_filter:
        q = q.where(Panel.status == status_filter)
    if search:
        like = f"%{search}%"
        q = q.where(Panel.name.ilike(like) | Panel.device_id.ilike(like))
    panels = (await db.execute(q)).scalars().all()
    online_ids = await manager.online_device_ids()
    return [await _panel_out(p, online_ids) for p in panels]


# E'tibor: /map yo'li /{panel_id} dan OLDIN turishi shart, aks holda
# "map" UUID sifatida parse qilinib 422 qaytadi.
@router.get("/map", response_model=list[PanelMapOut])
async def panels_map(db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)):
    """Barcha ro'yxatdan o'tgan qurilmalar IP bo'yicha aniqlangan joylashuvi bilan."""
    panels = (
        await db.execute(
            select(Panel)
            .options(selectinload(Panel.location))
            .where(Panel.is_registered.is_(True))
            .order_by(Panel.created_at.desc())
        )
    ).scalars().all()
    online_ids = await manager.online_device_ids()
    result: list[PanelMapOut] = []
    for p in panels:
        if p.geo_lat is None or p.geo_lng is None:
            # geo hali aniqlanmagan bo'lsa, fonda qayta urinish
            asyncio.create_task(update_panel_geo(p.id, p.ip_address))
            continue
        result.append(
            PanelMapOut(
                id=p.id,
                device_id=p.device_id,
                name=p.name,
                status=PanelStatus.online if p.device_id in online_ids else PanelStatus.offline,
                ip_address=p.ip_address,
                last_ping=p.last_ping,
                latitude=p.geo_lat,
                longitude=p.geo_lng,
                city=p.geo_city,
                country=p.geo_country,
                location_name=p.location.name if p.location else None,
                source=p.geo_source,
                accuracy=p.geo_accuracy,
                address=p.geo_address,
            )
        )
    return result


@router.post("/register", response_model=PanelRegisterOut)
async def register_panel(body: PanelRegister, request: Request, db: AsyncSession = Depends(get_db)):
    ip = client_ip(request) or "unknown"
    bucket = TokenBucket(manager.redis, capacity=10, refill_per_sec=1 / 6)
    if not await bucket.allow(f"register:{ip}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Juda ko'p ro'yxatdan o'tish urinishi")

    panel = (
        await db.execute(select(Panel).where(Panel.device_id == body.device_id))
    ).scalar_one_or_none()
    if panel is None:
        panel = Panel(
            device_id=body.device_id,
            name=f"Panel {body.device_id[:8]}",
            is_registered=True,
            registered_at=datetime.now(timezone.utc),
        )
        db.add(panel)
    panel.screen_width = body.screen_width or panel.screen_width
    panel.screen_height = body.screen_height or panel.screen_height
    panel.app_version = body.app_version or panel.app_version
    panel.ip_address = ip
    panel.is_registered = True
    panel.registered_at = panel.registered_at or datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(panel)
    asyncio.create_task(update_panel_geo(panel.id, ip))

    await manager.notify_admins("PANEL_REGISTERED", {"panel_id": str(panel.id), "device_id": panel.device_id})
    return PanelRegisterOut(
        panel_id=panel.id,
        device_id=panel.device_id,
        device_secret=generate_device_secret(panel.device_id),
        ws_path=f"/ws/panel/{panel.device_id}",
        kiosk_password_hash=await _kiosk_password_hash(db),
    )


@router.get("/{panel_id}", response_model=PanelOut)
async def get_panel(panel_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)):
    panel = (
        await db.execute(
            select(Panel).where(Panel.id == panel_id).options(selectinload(Panel.location))
        )
    ).scalar_one_or_none()
    if panel is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Panel topilmadi")
    online_ids = await manager.online_device_ids()
    return await _panel_out(panel, online_ids)


@router.put("/{panel_id}", response_model=PanelOut)
async def update_panel(
    panel_id: uuid.UUID,
    body: PanelUpdate,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_admin),
):
    panel = await db.get(Panel, panel_id, options=[selectinload(Panel.location)])
    if panel is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Panel topilmadi")
    data = body.model_dump(exclude_unset=True)
    if "location_id" in data and data["location_id"] is not None:
        if await db.get(Location, data["location_id"]) is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Joy topilmadi")
    for k, v in data.items():
        setattr(panel, k, v)
    await db.commit()
    await db.refresh(panel)
    if "orientation" in data:
        await manager.send_to_panel(panel.device_id, "ORIENTATION", {"orientation": panel.orientation.value})
    return await _panel_out(panel)


@router.delete("/{panel_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_panel(panel_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_admin)):
    panel = await db.get(Panel, panel_id)
    if panel is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Panel topilmadi")
    await manager.send_to_panel(panel.device_id, "COMMAND", {"action": "deactivated"})
    await db.delete(panel)
    await db.commit()


@router.get("/{panel_id}/status")
async def panel_status(panel_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)):
    panel = await db.get(Panel, panel_id)
    if panel is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Panel topilmadi")
    online = panel.device_id in await manager.online_device_ids()
    return {
        "panel_id": str(panel.id),
        "status": "online" if online else panel.status.value,
        "last_ping": panel.last_ping,
        "ip_address": panel.ip_address,
        "app_version": panel.app_version,
    }


@router.post("/{panel_id}/command", status_code=status.HTTP_202_ACCEPTED)
async def send_command(
    panel_id: uuid.UUID,
    body: PanelCommand,
    db: AsyncSession = Depends(get_db),
    admin: Admin = Depends(require_admin),
):
    panel = await db.get(Panel, panel_id)
    if panel is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Panel topilmadi")
    await manager.send_to_panel(panel.device_id, "COMMAND", {"action": body.action})
    db.add(
        PanelLog(
            panel_id=panel.id,
            event_type=PanelEventType.content_changed,
            message=f"Buyruq yuborildi: {body.action}",
            meta={"action": body.action, "by": admin.email},
        )
    )
    await db.commit()
    return {"sent": True, "action": body.action}


@router.post("/{panel_id}/volume", status_code=status.HTTP_202_ACCEPTED)
async def set_volume(
    panel_id: uuid.UUID, body: VolumeCommand, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_admin)
):
    panel = await db.get(Panel, panel_id)
    if panel is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Panel topilmadi")
    panel.volume = body.level
    await db.commit()
    await manager.send_to_panel(panel.device_id, "VOLUME", {"level": body.level})
    return {"sent": True, "level": body.level}


@router.post("/{panel_id}/brightness", status_code=status.HTTP_202_ACCEPTED)
async def set_brightness(
    panel_id: uuid.UUID, body: BrightnessCommand, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_admin)
):
    panel = await db.get(Panel, panel_id)
    if panel is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Panel topilmadi")
    panel.brightness = body.level
    await db.commit()
    await manager.send_to_panel(panel.device_id, "BRIGHTNESS", {"level": body.level})
    return {"sent": True, "level": body.level}


@router.get("/{panel_id}/zones", response_model=list[PanelZoneOut])
async def list_zones(
    panel_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)
):
    zones = (
        await db.execute(
            select(PanelZone).where(PanelZone.panel_id == panel_id).order_by(PanelZone.z_index)
        )
    ).scalars().all()
    return [PanelZoneOut.model_validate(z) for z in zones]


@router.post("/{panel_id}/zones", response_model=PanelZoneOut, status_code=status.HTTP_201_CREATED)
async def create_zone(
    panel_id: uuid.UUID,
    body: PanelZoneCreate,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_admin),
):
    panel = await db.get(Panel, panel_id)
    if panel is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Panel topilmadi")
    zone = PanelZone(panel_id=panel_id, **body.model_dump())
    db.add(zone)
    await db.commit()
    await db.refresh(zone)
    await push_content_to_panel(db, panel)
    return PanelZoneOut.model_validate(zone)


@router.put("/{panel_id}/zones", response_model=list[PanelZoneOut])
async def replace_zones(
    panel_id: uuid.UUID,
    body: list[PanelZoneCreate],
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_admin),
):
    """Barcha zonalarni bir yo'la almashtiradi (preset bo'lish uchun)."""
    if len(body) > 12:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Ko'pi bilan 12 ta zona")
    panel = await db.get(Panel, panel_id)
    if panel is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Panel topilmadi")
    await db.execute(delete(PanelZone).where(PanelZone.panel_id == panel_id))
    zones = [PanelZone(panel_id=panel_id, **z.model_dump()) for z in body]
    db.add_all(zones)
    await db.commit()
    for z in zones:
        await db.refresh(z)
    await push_content_to_panel(db, panel)
    return [PanelZoneOut.model_validate(z) for z in zones]


@router.put("/{panel_id}/zones/{zone_id}", response_model=PanelZoneOut)
async def update_zone(
    panel_id: uuid.UUID,
    zone_id: uuid.UUID,
    body: PanelZoneUpdate,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_admin),
):
    zone = (
        await db.execute(
            select(PanelZone).where(PanelZone.id == zone_id, PanelZone.panel_id == panel_id)
        )
    ).scalar_one_or_none()
    if zone is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Zona topilmadi")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(zone, k, v)
    await db.commit()
    await db.refresh(zone)
    panel = await db.get(Panel, panel_id)
    if panel:
        await push_content_to_panel(db, panel)
    return PanelZoneOut.model_validate(zone)


@router.delete("/{panel_id}/zones/{zone_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_zone(
    panel_id: uuid.UUID,
    zone_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_admin),
):
    zone = (
        await db.execute(
            select(PanelZone).where(PanelZone.id == zone_id, PanelZone.panel_id == panel_id)
        )
    ).scalar_one_or_none()
    if zone is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Zona topilmadi")
    await db.delete(zone)
    await db.commit()
    panel = await db.get(Panel, panel_id)
    if panel:
        await push_content_to_panel(db, panel)


@router.get("/{panel_id}/logs", response_model=list[PanelLogOut])
async def panel_logs(
    panel_id: uuid.UUID,
    limit: int = Query(default=100, le=500),
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_viewer),
):
    logs = (
        await db.execute(
            select(PanelLog).where(PanelLog.panel_id == panel_id).order_by(PanelLog.created_at.desc()).limit(limit)
        )
    ).scalars().all()
    return [PanelLogOut.model_validate(l) for l in logs]


@router.get("/{panel_id}/playlists", response_model=list[PanelPlaylistOut])
async def panel_playlists(
    panel_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)
):
    links = (
        await db.execute(
            select(PanelPlaylist)
            .where(PanelPlaylist.panel_id == panel_id)
            .order_by(PanelPlaylist.priority.desc())
        )
    ).scalars().all()
    return [PanelPlaylistOut.model_validate(l) for l in links]


@router.post("/{panel_id}/assign-playlist", response_model=PanelPlaylistOut, status_code=status.HTTP_201_CREATED)
async def assign_playlist(
    panel_id: uuid.UUID,
    body: AssignPlaylistRequest,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_admin),
):
    panel = await db.get(Panel, panel_id)
    if panel is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Panel topilmadi")
    if await db.get(Playlist, body.playlist_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pleylist topilmadi")
    if body.days_of_week and any(d < 0 or d > 6 for d in body.days_of_week):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Hafta kunlari 0-6 oralig'ida bo'lishi kerak")

    existing = (
        await db.execute(
            select(PanelPlaylist).where(
                PanelPlaylist.panel_id == panel_id, PanelPlaylist.playlist_id == body.playlist_id
            )
        )
    ).scalar_one_or_none()
    link = existing or PanelPlaylist(panel_id=panel_id, playlist_id=body.playlist_id)
    link.schedule_type = body.schedule_type
    link.start_time = body.start_time
    link.end_time = body.end_time
    link.days_of_week = body.days_of_week
    link.priority = body.priority
    link.is_active = True
    if existing is None:
        db.add(link)
    await db.commit()
    await db.refresh(link)

    await push_content_to_panel(db, panel)
    return PanelPlaylistOut.model_validate(link)


@router.delete("/{panel_id}/playlists/{playlist_id}", status_code=status.HTTP_204_NO_CONTENT)
async def unassign_playlist(
    panel_id: uuid.UUID,
    playlist_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_admin),
):
    link = (
        await db.execute(
            select(PanelPlaylist).where(
                PanelPlaylist.panel_id == panel_id, PanelPlaylist.playlist_id == playlist_id
            )
        )
    ).scalar_one_or_none()
    if link is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Bog'lanish topilmadi")
    await db.delete(link)
    await db.commit()
    panel = await db.get(Panel, panel_id)
    if panel:
        await push_content_to_panel(db, panel)
