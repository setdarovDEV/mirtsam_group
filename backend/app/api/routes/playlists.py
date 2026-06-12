import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import require_admin, require_viewer
from app.db.session import get_db
from app.models import Admin, FileType, MediaFile, Panel, PanelPlaylist, Playlist, PlaylistItem
from app.schemas import (
    PlaylistCreate,
    PlaylistDetailOut,
    PlaylistItemCreate,
    PlaylistItemOut,
    PlaylistOut,
    PlaylistUpdate,
    ReorderRequest,
)
from app.services.lexorank import rank_between
from app.services.playlist_resolver import push_content_to_panel

router = APIRouter(prefix="/playlists", tags=["playlists"])


async def _load(db: AsyncSession, playlist_id: uuid.UUID) -> Playlist:
    pl = (
        await db.execute(
            select(Playlist).where(Playlist.id == playlist_id).options(selectinload(Playlist.items))
        )
    ).scalar_one_or_none()
    if pl is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pleylist topilmadi")
    return pl


def _summary(pl: Playlist) -> PlaylistOut:
    out = PlaylistOut.model_validate(pl)
    out.items_count = len(pl.items)
    out.total_duration = sum(
        (it.display_duration if it.media_file.file_type == FileType.image else (it.media_file.duration or 0))
        for it in pl.items
    )
    return out


def _detail(pl: Playlist) -> PlaylistDetailOut:
    base = _summary(pl)
    out = PlaylistDetailOut(**base.model_dump(), items=[])
    out.items = [_item_out(it) for it in pl.items]
    return out


def _item_out(it: PlaylistItem) -> PlaylistItemOut:
    from app.api.routes.media import _media_out

    data = PlaylistItemOut.model_validate(it)
    data.media_file = _media_out(it.media_file)
    return data


async def _repush_assigned_panels(db: AsyncSession, playlist_id: uuid.UUID) -> None:
    """Playlist changed: push fresh content to every panel it is assigned to."""
    panels = (
        await db.execute(
            select(Panel).join(PanelPlaylist).where(PanelPlaylist.playlist_id == playlist_id)
        )
    ).scalars().all()
    for panel in panels:
        await push_content_to_panel(db, panel)


@router.get("/", response_model=list[PlaylistOut])
async def list_playlists(db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)):
    pls = (
        await db.execute(select(Playlist).options(selectinload(Playlist.items)).order_by(Playlist.created_at.desc()))
    ).scalars().all()
    return [_summary(p) for p in pls]


@router.post("/", response_model=PlaylistDetailOut, status_code=status.HTTP_201_CREATED)
async def create_playlist(
    body: PlaylistCreate, db: AsyncSession = Depends(get_db), admin: Admin = Depends(require_admin)
):
    pl = Playlist(**body.model_dump(), created_by=admin.id)
    db.add(pl)
    await db.commit()
    return _detail(await _load(db, pl.id))


@router.get("/{playlist_id}", response_model=PlaylistDetailOut)
async def get_playlist(playlist_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)):
    return _detail(await _load(db, playlist_id))


@router.put("/{playlist_id}", response_model=PlaylistDetailOut)
async def update_playlist(
    playlist_id: uuid.UUID,
    body: PlaylistUpdate,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_admin),
):
    pl = await _load(db, playlist_id)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(pl, k, v)
    await db.commit()
    await _repush_assigned_panels(db, playlist_id)
    return _detail(await _load(db, playlist_id))


@router.delete("/{playlist_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_playlist(playlist_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_admin)):
    pl = await _load(db, playlist_id)
    await db.delete(pl)
    await db.commit()


@router.post("/{playlist_id}/duplicate", response_model=PlaylistDetailOut, status_code=status.HTTP_201_CREATED)
async def duplicate_playlist(
    playlist_id: uuid.UUID, db: AsyncSession = Depends(get_db), admin: Admin = Depends(require_admin)
):
    src = await _load(db, playlist_id)
    copy = Playlist(
        name=f"{src.name} (nusxa)", description=src.description, loop_mode=src.loop_mode, created_by=admin.id
    )
    db.add(copy)
    await db.flush()
    for it in src.items:
        db.add(
            PlaylistItem(
                playlist_id=copy.id,
                media_file_id=it.media_file_id,
                order_rank=it.order_rank,
                display_duration=it.display_duration,
                transition_effect=it.transition_effect,
            )
        )
    await db.commit()
    return _detail(await _load(db, copy.id))


@router.post("/{playlist_id}/items", response_model=PlaylistItemOut, status_code=status.HTTP_201_CREATED)
async def add_item(
    playlist_id: uuid.UUID,
    body: PlaylistItemCreate,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_admin),
):
    pl = await _load(db, playlist_id)
    if await db.get(MediaFile, body.media_file_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Media fayl topilmadi")
    last_rank = pl.items[-1].order_rank if pl.items else None
    item = PlaylistItem(
        playlist_id=playlist_id,
        media_file_id=body.media_file_id,
        order_rank=rank_between(last_rank, None),
        display_duration=body.display_duration,
        transition_effect=body.transition_effect,
    )
    db.add(item)
    await db.commit()
    item = (
        await db.execute(select(PlaylistItem).where(PlaylistItem.id == item.id))
    ).scalar_one()
    await _repush_assigned_panels(db, playlist_id)
    return _item_out(item)


@router.put("/{playlist_id}/items/reorder", response_model=PlaylistDetailOut)
async def reorder_items(
    playlist_id: uuid.UUID,
    body: ReorderRequest,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_admin),
):
    pl = await _load(db, playlist_id)
    items = {it.id: it for it in pl.items}
    moving = items.get(body.item_id)
    if moving is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Element topilmadi")

    ordered = [it for it in pl.items if it.id != body.item_id]
    if body.after_item_id is None:
        prev_rank = None
        next_rank = ordered[0].order_rank if ordered else None
    else:
        after = items.get(body.after_item_id)
        if after is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "after_item topilmadi")
        idx = ordered.index(after)
        prev_rank = after.order_rank
        next_rank = ordered[idx + 1].order_rank if idx + 1 < len(ordered) else None

    moving.order_rank = rank_between(prev_rank, next_rank)
    await db.commit()
    await _repush_assigned_panels(db, playlist_id)
    return _detail(await _load(db, playlist_id))


@router.delete("/{playlist_id}/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_item(
    playlist_id: uuid.UUID,
    item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_admin),
):
    item = (
        await db.execute(
            select(PlaylistItem).where(PlaylistItem.id == item_id, PlaylistItem.playlist_id == playlist_id)
        )
    ).scalar_one_or_none()
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Element topilmadi")
    await db.delete(item)
    await db.commit()
    await _repush_assigned_panels(db, playlist_id)
