import uuid

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import decode_token
from app.db.session import get_db
from app.models import Admin, AdminRole

bearer = HTTPBearer(auto_error=False)


async def get_current_admin(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: AsyncSession = Depends(get_db),
) -> Admin:
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token talab qilinadi")
    payload = decode_token(creds.credentials, "access")
    if payload is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token yaroqsiz yoki muddati tugagan")
    admin = await db.get(Admin, uuid.UUID(payload["sub"]))
    if admin is None or not admin.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Admin topilmadi yoki bloklangan")
    return admin


def require_roles(*roles: AdminRole):
    async def checker(admin: Admin = Depends(get_current_admin)) -> Admin:
        if admin.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Ruxsat yetarli emas")
        return admin

    return checker


# viewer can read; admin and super_admin can write; only super_admin manages admins
require_viewer = require_roles(AdminRole.super_admin, AdminRole.admin, AdminRole.viewer)
require_admin = require_roles(AdminRole.super_admin, AdminRole.admin)
require_super_admin = require_roles(AdminRole.super_admin)
