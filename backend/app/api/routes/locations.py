import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin, require_viewer
from app.db.session import get_db
from app.models import Admin, Location, Panel, PanelStatus
from app.schemas import LocationCreate, LocationOut, LocationUpdate, PanelOut
from app.services.ws_manager import manager

router = APIRouter(prefix="/locations", tags=["locations"])


def _with_counts_query():
    online = func.count(case((Panel.status == PanelStatus.online, 1)))
    return (
        select(Location, func.count(Panel.id).label("panels_count"), online.label("online_count"))
        .outerjoin(Panel, Panel.location_id == Location.id)
        .group_by(Location.id)
        .order_by(Location.created_at.desc())
    )


def _serialize(row) -> LocationOut:
    loc, panels_count, online_count = row
    out = LocationOut.model_validate(loc)
    out.panels_count = panels_count
    out.online_count = online_count
    return out


@router.get("/", response_model=list[LocationOut])
async def list_locations(db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)):
    rows = (await db.execute(_with_counts_query())).all()
    return [_serialize(r) for r in rows]


@router.post("/", response_model=LocationOut, status_code=status.HTTP_201_CREATED)
async def create_location(
    body: LocationCreate, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_admin)
):
    loc = Location(**body.model_dump())
    db.add(loc)
    await db.commit()
    await db.refresh(loc)
    return LocationOut.model_validate(loc)


@router.get("/{location_id}", response_model=LocationOut)
async def get_location(
    location_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)
):
    row = (await db.execute(_with_counts_query().where(Location.id == location_id))).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Joy topilmadi")
    return _serialize(row)


@router.put("/{location_id}", response_model=LocationOut)
async def update_location(
    location_id: uuid.UUID,
    body: LocationUpdate,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_admin),
):
    loc = await db.get(Location, location_id)
    if loc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Joy topilmadi")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(loc, k, v)
    await db.commit()
    await db.refresh(loc)
    return LocationOut.model_validate(loc)


@router.delete("/{location_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_location(
    location_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_admin)
):
    loc = await db.get(Location, location_id)
    if loc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Joy topilmadi")
    panel_count = (
        await db.execute(select(func.count(Panel.id)).where(Panel.location_id == location_id))
    ).scalar_one()
    if panel_count:
        raise HTTPException(status.HTTP_409_CONFLICT, "Avval joydagi panellarni ko'chiring yoki o'chiring")
    await db.delete(loc)
    await db.commit()


@router.get("/{location_id}/panels", response_model=list[PanelOut])
async def location_panels(
    location_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)
):
    panels = (
        await db.execute(
            select(Panel).where(Panel.location_id == location_id).order_by(Panel.created_at.desc())
        )
    ).scalars().all()
    online_ids = await manager.online_device_ids()
    result = []
    for p in panels:
        out = PanelOut.model_validate(p)
        out.status = PanelStatus.online if p.device_id in online_ids else PanelStatus.offline
        result.append(out)
    return result
