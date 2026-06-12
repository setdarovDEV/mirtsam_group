from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_super_admin, require_viewer
from app.core.security import hash_kiosk_password
from app.db.session import get_db
from app.models import Admin, Setting
from app.services.ws_manager import manager

router = APIRouter(prefix="/settings", tags=["settings"])


class KioskPasswordUpdate(BaseModel):
    password: str = Field(min_length=4, max_length=32)


@router.get("/")
async def get_settings_view(db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)):
    kiosk = await db.get(Setting, "kiosk_password")
    return {"kiosk_password_set": kiosk is not None}


@router.put("/kiosk-password")
async def set_kiosk_password(
    body: KioskPasswordUpdate, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_super_admin)
):
    row = await db.get(Setting, "kiosk_password")
    if row is None:
        db.add(Setting(key="kiosk_password", value=body.password))
    else:
        row.value = body.password
    await db.commit()
    # panels store only the hash; push the new one to all of them
    await manager.broadcast_panels("KIOSK_PASSWORD", {"hash": hash_kiosk_password(body.password)})
    return {"updated": True}
