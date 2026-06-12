"""Resolves which playlist a panel must play right now.

A panel can have several assignments, each with a schedule window
(start/end time, weekday mask) and a priority. Selection algorithm:

1. Filter to active assignments whose schedule covers `now`.
   Overnight windows (e.g. 22:00–06:00) are handled by splitting the
   comparison: the window matches when start <= t OR t < end.
2. Among matches, pick by (priority DESC, schedule specificity DESC,
   created_at DESC) — a scheduled assignment beats an `always` one at
   equal priority, mirroring CSS-like specificity rules.
"""

import uuid
from datetime import datetime, time

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import Panel, PanelPlaylist, PanelZone, Playlist, PlaylistItem, ScheduleType


def _window_matches(link: PanelPlaylist, now: datetime) -> bool:
    if link.schedule_type == ScheduleType.always:
        return True
    if link.days_of_week and now.weekday() not in link.days_of_week:
        return False
    start: time | None = link.start_time
    end: time | None = link.end_time
    if start is None or end is None:
        return True
    t = now.time()
    if start <= end:
        return start <= t < end
    return t >= start or t < end  # overnight window


def _specificity(link: PanelPlaylist) -> int:
    score = 0
    if link.schedule_type == ScheduleType.scheduled:
        score += 2
    if link.days_of_week:
        score += 1
    return score


async def resolve_active_playlist(
    db: AsyncSession, panel_id: uuid.UUID, now: datetime | None = None
) -> Playlist | None:
    now = now or datetime.now()
    links = (
        await db.execute(
            select(PanelPlaylist)
            .where(PanelPlaylist.panel_id == panel_id, PanelPlaylist.is_active.is_(True))
            .options(selectinload(PanelPlaylist.playlist))
        )
    ).scalars().all()

    candidates = [l for l in links if l.playlist and l.playlist.is_active and _window_matches(l, now)]
    if not candidates:
        return None
    best = max(candidates, key=lambda l: (l.priority, _specificity(l), l.created_at))
    return best.playlist


async def build_content_payload(db: AsyncSession, playlist: Playlist, media_url) -> dict:
    """Serialize a playlist into the CONTENT_UPDATE payload panels consume."""
    items = (
        await db.execute(
            select(PlaylistItem)
            .where(PlaylistItem.playlist_id == playlist.id)
            .order_by(PlaylistItem.order_rank)
        )
    ).scalars().all()
    return {
        "playlist_id": str(playlist.id),
        "name": playlist.name,
        "loop": playlist.loop_mode,
        "items": [
            {
                "id": str(it.id),
                "media_id": str(it.media_file_id),
                "type": it.media_file.file_type.value,
                "url": media_url(it.media_file.storage_path),
                "mime_type": it.media_file.mime_type,
                "duration": it.display_duration
                if it.media_file.file_type.value == "image"
                else it.media_file.duration,
                "transition": it.transition_effect.value,
                "checksum": str(it.media_file.id),
            }
            for it in items
        ],
    }


async def build_zones_payload(db: AsyncSession, panel: Panel, media_url) -> list[dict]:
    """Serialize all panel zones with their playlist content into WS payload."""
    zones = (
        await db.execute(
            select(PanelZone)
            .where(PanelZone.panel_id == panel.id)
            .order_by(PanelZone.z_index)
        )
    ).scalars().all()

    result: list[dict] = []
    for z in zones:
        zone_data: dict = {
            "id": str(z.id),
            "x": z.x,
            "y": z.y,
            "width": z.width,
            "height": z.height,
            "z_index": z.z_index,
            "loop": True,
            "items": [],
        }
        if z.playlist_id is not None and z.playlist is not None and z.playlist.is_active:
            items = (
                await db.execute(
                    select(PlaylistItem)
                    .where(PlaylistItem.playlist_id == z.playlist_id)
                    .order_by(PlaylistItem.order_rank)
                )
            ).scalars().all()
            zone_data["loop"] = z.playlist.loop_mode
            zone_data["items"] = [
                {
                    "id": str(it.id),
                    "media_id": str(it.media_file_id),
                    "type": it.media_file.file_type.value,
                    "url": media_url(it.media_file.storage_path),
                    "mime_type": it.media_file.mime_type,
                    "duration": it.display_duration
                    if it.media_file.file_type.value == "image"
                    else it.media_file.duration,
                    "transition": it.transition_effect.value,
                    "checksum": str(it.media_file.id),
                }
                for it in items
            ]
        result.append(zone_data)
    return result


async def push_content_to_panel(db: AsyncSession, panel: Panel) -> bool:
    """Resolve and push the current playlist to one panel. Returns True if sent."""
    from app.services.storage import storage
    from app.services.ws_manager import manager

    playlist = await resolve_active_playlist(db, panel.id)
    zones = await build_zones_payload(db, panel, storage.presigned_url)
    if playlist is None:
        await manager.send_to_panel(
            panel.device_id, "CONTENT_UPDATE",
            {"playlist_id": None, "items": [], "orientation": panel.orientation.value, "zones": zones},
        )
        return False
    payload = await build_content_payload(db, playlist, storage.presigned_url)
    payload["orientation"] = panel.orientation.value
    payload["zones"] = zones
    await manager.send_to_panel(panel.device_id, "CONTENT_UPDATE", payload)
    return True
