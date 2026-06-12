import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from jose import JWTError, jwt
from passlib.context import CryptContext

from app.core.config import settings

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto", bcrypt__rounds=12)


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


def _create_token(subject: str, token_type: str, expires_delta: timedelta, extra: dict[str, Any] | None = None) -> str:
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": subject,
        "type": token_type,
        "iat": now,
        "exp": now + expires_delta,
        "jti": secrets.token_hex(8),
    }
    if extra:
        payload.update(extra)
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def create_access_token(admin_id: str, role: str) -> str:
    return _create_token(admin_id, "access", timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES), {"role": role})


def create_refresh_token(admin_id: str) -> str:
    return _create_token(admin_id, "refresh", timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS))


def decode_token(token: str, expected_type: str) -> dict[str, Any] | None:
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
    except JWTError:
        return None
    if payload.get("type") != expected_type:
        return None
    return payload


def generate_device_secret(device_id: str) -> str:
    """Deterministic per-device secret derived via HMAC, so a leaked secret
    for one panel cannot be used to impersonate another."""
    return hmac.new(
        settings.DEVICE_SECRET_SALT.encode(),
        device_id.encode(),
        hashlib.sha256,
    ).hexdigest()


def verify_device_secret(device_id: str, secret: str) -> bool:
    return hmac.compare_digest(generate_device_secret(device_id), secret)


def hash_kiosk_password(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()
