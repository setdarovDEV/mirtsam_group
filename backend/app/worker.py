"""Celery worker: heavy media post-processing off the request path."""

import json
import subprocess
import tempfile
import uuid
from pathlib import Path

from celery import Celery
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import MediaFile
from app.services.storage import storage

celery_app = Celery("signage", broker=settings.REDIS_URL, backend=settings.REDIS_URL)

# celery is sync: use a plain psycopg-style engine
_sync_engine = create_engine(settings.DATABASE_URL.replace("+asyncpg", ""), pool_pre_ping=True)


@celery_app.task(name="process_video", bind=True, max_retries=3, default_retry_delay=10)
def process_video(self, media_id: str) -> None:
    """Extract duration/resolution via ffprobe and a poster frame via ffmpeg."""
    with Session(_sync_engine) as db:
        media = db.execute(select(MediaFile).where(MediaFile.id == uuid.UUID(media_id))).scalar_one_or_none()
        if media is None:
            return
        data = storage.get(media.storage_path)
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "video"
            src.write_bytes(data)

            probe = subprocess.run(
                ["ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", str(src)],
                capture_output=True, text=True,
            )
            if probe.returncode == 0:
                info = json.loads(probe.stdout)
                media.duration = float(info.get("format", {}).get("duration") or 0) or None
                for stream in info.get("streams", []):
                    if stream.get("codec_type") == "video":
                        media.width = stream.get("width")
                        media.height = stream.get("height")
                        break

            thumb = Path(tmp) / "thumb.jpg"
            grab = subprocess.run(
                ["ffmpeg", "-y", "-i", str(src), "-ss", "1", "-vframes", "1", "-vf", "scale=480:-1", str(thumb)],
                capture_output=True,
            )
            if grab.returncode == 0 and thumb.exists():
                media.thumbnail_path = storage.upload(thumb.read_bytes(), "image/jpeg", "thumbnails", ".jpg")
        db.commit()
