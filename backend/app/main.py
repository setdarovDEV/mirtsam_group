import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import delete, select, text, update

from app.api.routes import admins, auth, dashboard, locations, media, panels, playlists, settings as settings_routes, ws
from app.core.config import settings
from app.core.security import hash_password
from app.db.base import Base
from app.db.session import async_session_factory, engine
from app.models import Admin, AdminRole, Panel, PanelLog, PanelStatus
from app.services.geoip import update_panel_geo
from app.services.storage import storage
from app.services.ws_manager import manager

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


async def _seed_superadmin() -> None:
    async with async_session_factory() as db:
        exists = (await db.execute(select(Admin).limit(1))).scalar_one_or_none()
        if exists is None:
            db.add(
                Admin(
                    email=settings.FIRST_SUPERADMIN_EMAIL,
                    full_name="Super Admin",
                    role=AdminRole.super_admin,
                    hashed_password=hash_password(settings.FIRST_SUPERADMIN_PASSWORD),
                )
            )
            await db.commit()
            logger.info("Seeded first super admin: %s", settings.FIRST_SUPERADMIN_EMAIL)


async def _heartbeat_reaper() -> None:
    """Mark panels offline when their last_ping is stale, and prune old logs.

    WS disconnects normally handle status, but a hard network drop never
    fires the close handler — the reaper is the safety net."""
    while True:
        try:
            cutoff = datetime.now(timezone.utc) - timedelta(seconds=settings.PANEL_OFFLINE_AFTER_SECONDS)
            online_ids = await manager.online_device_ids()
            async with async_session_factory() as db:
                stale = (
                    await db.execute(
                        select(Panel).where(Panel.status == PanelStatus.online, Panel.last_ping < cutoff)
                    )
                ).scalars().all()
                for panel in stale:
                    if panel.device_id not in online_ids:
                        panel.status = PanelStatus.offline
                        await manager.notify_admins(
                            "PANEL_OFFLINE", {"device_id": panel.device_id, "panel_id": str(panel.id)}
                        )
                log_cutoff = datetime.now(timezone.utc) - timedelta(days=settings.LOG_RETENTION_DAYS)
                await db.execute(delete(PanelLog).where(PanelLog.created_at < log_cutoff))
                await db.commit()
        except Exception:
            logger.exception("heartbeat reaper iteration failed")
        await asyncio.sleep(30)


async def _ping_loop() -> None:
    while True:
        await asyncio.sleep(25)
        with contextlib.suppress(Exception):
            await manager.broadcast_panels("PING", {"timestamp": datetime.now(timezone.utc).isoformat()})


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # create_all mavjud jadvalga ustun qo'shmaydi — geo ustunlar uchun mini-migratsiya
        for col, typ in (
            ("geo_lat", "double precision"),
            ("geo_lng", "double precision"),
            ("geo_city", "varchar(100)"),
            ("geo_country", "varchar(100)"),
            ("geo_source", "varchar(10)"),
            ("geo_accuracy", "double precision"),
            ("geo_address", "text"),
        ):
            await conn.execute(text(f"ALTER TABLE panels ADD COLUMN IF NOT EXISTS {col} {typ}"))
    await asyncio.to_thread(storage.ensure_bucket)
    await manager.start()
    await _seed_superadmin()
    # boot-time reset: no panel can be online before any WS connects
    async with async_session_factory() as db:
        await db.execute(update(Panel).where(Panel.status == PanelStatus.online).values(status=PanelStatus.offline))
        await db.commit()
        # geo'si hali aniqlanmagan panellarni fonda to'ldirish — eski panellar
        # ham xaritada ko'rinishi uchun (kesh tufayli ip-api limitiga urilmaydi)
        missing_geo = (
            await db.execute(
                select(Panel).where(Panel.is_registered.is_(True), Panel.geo_lat.is_(None))
            )
        ).scalars().all()
        for p in missing_geo:
            asyncio.create_task(update_panel_geo(p.id, p.ip_address))
    tasks = [asyncio.create_task(_heartbeat_reaper()), asyncio.create_task(_ping_loop())]
    yield
    for t in tasks:
        t.cancel()
    await manager.stop()
    await engine.dispose()


app = FastAPI(title=settings.APP_NAME, version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

api = settings.API_V1_PREFIX
app.include_router(auth.router, prefix=api)
app.include_router(locations.router, prefix=api)
app.include_router(panels.router, prefix=api)
app.include_router(media.router, prefix=api)
app.include_router(playlists.router, prefix=api)
app.include_router(admins.router, prefix=api)
app.include_router(dashboard.router, prefix=api)
app.include_router(settings_routes.router, prefix=api)
app.include_router(ws.router)


@app.get("/health")
async def health():
    return {"status": "ok"}
