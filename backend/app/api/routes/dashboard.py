from datetime import datetime, time, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import require_viewer
from app.db.session import get_db
from app.models import (
    Admin,
    Location,
    MediaFile,
    Panel,
    PanelEventType,
    PanelLog,
    PanelStatus,
    Playlist,
)
from app.schemas import DashboardStats, PanelLogOut
from app.services.ws_manager import manager

router = APIRouter(tags=["dashboard"])


@router.get("/dashboard/stats", response_model=DashboardStats)
async def stats(db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)):
    today_start = datetime.combine(datetime.now(timezone.utc).date(), time.min, tzinfo=timezone.utc)

    async def count(q):
        return (await db.execute(q)).scalar_one()

    total_panels = await count(select(func.count(Panel.id)))
    online_ids = await manager.online_device_ids()
    online = len(online_ids)
    return DashboardStats(
        total_panels=total_panels,
        online_panels=online,
        offline_panels=total_panels - online,
        total_locations=await count(select(func.count(Location.id))),
        total_media=await count(select(func.count(MediaFile.id))),
        total_playlists=await count(select(func.count(Playlist.id))),
        content_updates_today=await count(
            select(func.count(PanelLog.id)).where(
                PanelLog.event_type == PanelEventType.content_changed,
                PanelLog.created_at >= today_start,
            )
        ),
    )


@router.get("/logs", response_model=list[PanelLogOut])
async def all_logs(
    event_type: PanelEventType | None = None,
    limit: int = Query(default=100, le=1000),
    offset: int = 0,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_viewer),
):
    q = (
        select(PanelLog)
        .options(selectinload(PanelLog.panel))
        .order_by(PanelLog.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    if event_type:
        q = q.where(PanelLog.event_type == event_type)
    logs = (await db.execute(q)).scalars().all()
    out = []
    for l in logs:
        item = PanelLogOut.model_validate(l)
        item.panel_name = l.panel.name if l.panel else None
        out.append(item)
    return out
