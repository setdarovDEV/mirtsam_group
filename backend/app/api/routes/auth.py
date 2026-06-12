import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_admin
from app.core.config import settings
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    verify_password,
)
from app.db.session import get_db
from app.models import Admin
from app.schemas import AdminOut, LoginRequest, RefreshRequest, TokenPair
from app.services.rate_limit import TokenBucket
from app.services.ws_manager import manager

router = APIRouter(prefix="/auth", tags=["auth"])

REFRESH_BLACKLIST = "auth:revoked:{jti}"


def _login_bucket() -> TokenBucket:
    # 5 attempts burst, refills 1 token / 12s per IP+email
    return TokenBucket(manager.redis, capacity=5, refill_per_sec=1 / 12)


@router.post("/login", response_model=TokenPair)
async def login(body: LoginRequest, request: Request, db: AsyncSession = Depends(get_db)):
    ip = request.client.host if request.client else "unknown"
    if not await _login_bucket().allow(f"login:{ip}:{body.email}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Juda ko'p urinish. Keyinroq qayta urining.")

    admin = (await db.execute(select(Admin).where(Admin.email == body.email))).scalar_one_or_none()
    if admin is None or not verify_password(body.password, admin.hashed_password):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Email yoki parol noto'g'ri")
    if not admin.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Hisob bloklangan")

    admin.last_login = datetime.now(timezone.utc)
    await db.commit()
    return TokenPair(
        access_token=create_access_token(str(admin.id), admin.role.value),
        refresh_token=create_refresh_token(str(admin.id)),
    )


@router.post("/refresh", response_model=TokenPair)
async def refresh(body: RefreshRequest, db: AsyncSession = Depends(get_db)):
    payload = decode_token(body.refresh_token, "refresh")
    if payload is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Refresh token yaroqsiz")
    if await manager.redis.exists(REFRESH_BLACKLIST.format(jti=payload["jti"])):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token bekor qilingan")

    admin = await db.get(Admin, uuid.UUID(payload["sub"]))
    if admin is None or not admin.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Admin topilmadi")

    # rotate: old refresh token is single-use
    await manager.redis.setex(
        REFRESH_BLACKLIST.format(jti=payload["jti"]), settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400, "1"
    )
    return TokenPair(
        access_token=create_access_token(str(admin.id), admin.role.value),
        refresh_token=create_refresh_token(str(admin.id)),
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(body: RefreshRequest, _: Admin = Depends(get_current_admin)):
    payload = decode_token(body.refresh_token, "refresh")
    if payload:
        await manager.redis.setex(
            REFRESH_BLACKLIST.format(jti=payload["jti"]), settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400, "1"
        )


@router.get("/me", response_model=AdminOut)
async def me(admin: Admin = Depends(get_current_admin)):
    return admin
