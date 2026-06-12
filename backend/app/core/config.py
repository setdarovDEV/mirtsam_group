from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    APP_NAME: str = "Digital Signage System"
    API_V1_PREFIX: str = "/api/v1"
    DEBUG: bool = False

    DATABASE_URL: str = "postgresql+asyncpg://signage:signage@postgres:5432/signage"
    REDIS_URL: str = "redis://redis:6379/0"

    JWT_SECRET_KEY: str = "change-me-in-production"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    MINIO_ENDPOINT: str = "minio:9000"
    MINIO_PUBLIC_ENDPOINT: str = "localhost:9000"
    MINIO_ACCESS_KEY: str = "minioadmin"
    MINIO_SECRET_KEY: str = "minioadmin"
    MINIO_BUCKET: str = "signage-media"
    MINIO_SECURE: bool = False
    PRESIGNED_URL_EXPIRE_HOURS: int = 12

    KIOSK_MASTER_PASSWORD: str = "0000"
    DEVICE_SECRET_SALT: str = "device-secret-salt"

    CORS_ORIGINS: str = "http://localhost:5173,http://localhost:3000"
    MAX_IMAGE_SIZE_MB: int = 50
    MAX_VIDEO_SIZE_MB: int = 2048

    PANEL_OFFLINE_AFTER_SECONDS: int = 60
    LOG_RETENTION_DAYS: int = 90

    FIRST_SUPERADMIN_EMAIL: str = "admin@signage.uz"
    FIRST_SUPERADMIN_PASSWORD: str = "Admin123!"

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
