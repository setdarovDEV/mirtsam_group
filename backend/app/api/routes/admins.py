import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_super_admin
from app.core.security import hash_password
from app.db.session import get_db
from app.models import Admin, AdminRole
from app.schemas import AdminCreate, AdminOut, AdminUpdate

router = APIRouter(prefix="/admins", tags=["admins"])


@router.get("/", response_model=list[AdminOut])
async def list_admins(db: AsyncSession = Depends(get_db), _: Admin = Depends(require_super_admin)):
    admins = (await db.execute(select(Admin).order_by(Admin.created_at))).scalars().all()
    return [AdminOut.model_validate(a) for a in admins]


@router.post("/", response_model=AdminOut, status_code=status.HTTP_201_CREATED)
async def create_admin(body: AdminCreate, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_super_admin)):
    exists = (await db.execute(select(Admin).where(Admin.email == body.email))).scalar_one_or_none()
    if exists:
        raise HTTPException(status.HTTP_409_CONFLICT, "Bu email allaqachon ro'yxatdan o'tgan")
    admin = Admin(
        email=body.email,
        full_name=body.full_name,
        role=body.role,
        hashed_password=hash_password(body.password),
    )
    db.add(admin)
    await db.commit()
    await db.refresh(admin)
    return AdminOut.model_validate(admin)


@router.put("/{admin_id}", response_model=AdminOut)
async def update_admin(
    admin_id: uuid.UUID,
    body: AdminUpdate,
    db: AsyncSession = Depends(get_db),
    current: Admin = Depends(require_super_admin),
):
    admin = await db.get(Admin, admin_id)
    if admin is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Admin topilmadi")
    data = body.model_dump(exclude_unset=True)
    if admin.id == current.id and data.get("is_active") is False:
        raise HTTPException(status.HTTP_409_CONFLICT, "O'zingizni bloklay olmaysiz")
    if "password" in data:
        admin.hashed_password = hash_password(data.pop("password"))
    for k, v in data.items():
        setattr(admin, k, v)
    await db.commit()
    await db.refresh(admin)
    return AdminOut.model_validate(admin)


@router.delete("/{admin_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_admin(
    admin_id: uuid.UUID, db: AsyncSession = Depends(get_db), current: Admin = Depends(require_super_admin)
):
    if admin_id == current.id:
        raise HTTPException(status.HTTP_409_CONFLICT, "O'zingizni o'chira olmaysiz")
    admin = await db.get(Admin, admin_id)
    if admin is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Admin topilmadi")
    await db.delete(admin)
    await db.commit()
