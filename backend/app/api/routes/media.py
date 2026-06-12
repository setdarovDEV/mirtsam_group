import io
import os
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import RedirectResponse
from PIL import Image
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin, require_viewer
from app.core.config import settings
from app.db.session import get_db
from app.models import Admin, FileType, MediaFile, PlaylistItem
from app.schemas import MediaOut
from app.services.storage import storage

router = APIRouter(prefix="/media", tags=["media"])

IMAGE_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif"}
VIDEO_TYPES = {"video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov"}


def _media_out(m: MediaFile) -> MediaOut:
    out = MediaOut.model_validate(m)
    out.url = storage.presigned_url(m.storage_path)
    out.thumbnail_url = storage.presigned_url(m.thumbnail_path) if m.thumbnail_path else None
    return out


@router.get("/", response_model=list[MediaOut])
async def list_media(
    file_type: FileType | None = Query(default=None, alias="type"),
    search: str | None = None,
    db: AsyncSession = Depends(get_db),
    _: Admin = Depends(require_viewer),
):
    q = select(MediaFile).order_by(MediaFile.created_at.desc())
    if file_type:
        q = q.where(MediaFile.file_type == file_type)
    if search:
        q = q.where(MediaFile.name.ilike(f"%{search}%"))
    files = (await db.execute(q)).scalars().all()
    return [_media_out(m) for m in files]


@router.post("/upload", response_model=MediaOut, status_code=status.HTTP_201_CREATED)
async def upload_media(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    admin: Admin = Depends(require_admin),
):
    content_type = file.content_type or ""
    if content_type in IMAGE_TYPES:
        file_type, ext = FileType.image, IMAGE_TYPES[content_type]
        max_bytes = settings.MAX_IMAGE_SIZE_MB * 1024 * 1024
    elif content_type in VIDEO_TYPES:
        file_type, ext = FileType.video, VIDEO_TYPES[content_type]
        max_bytes = settings.MAX_VIDEO_SIZE_MB * 1024 * 1024
    else:
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, f"Qo'llab-quvvatlanmaydigan format: {content_type}")

    data = await file.read()
    if len(data) > max_bytes:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Fayl hajmi limitdan oshib ketdi")

    width = height = None
    thumbnail_path = None
    if file_type == FileType.image:
        try:
            img = Image.open(io.BytesIO(data))
            width, height = img.size
            img.thumbnail((480, 480))
            buf = io.BytesIO()
            img.convert("RGB").save(buf, format="JPEG", quality=80)
            thumbnail_path = storage.upload(buf.getvalue(), "image/jpeg", "thumbnails", ".jpg")
        except Exception:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Rasm faylini o'qib bo'lmadi")

    storage_path = storage.upload(data, content_type, file_type.value + "s", ext)

    media = MediaFile(
        name=os.path.splitext(file.filename or "fayl")[0][:200],
        file_type=file_type,
        mime_type=content_type,
        file_size=len(data),
        width=width,
        height=height,
        storage_path=storage_path,
        thumbnail_path=thumbnail_path,
        uploaded_by=admin.id,
    )
    db.add(media)
    await db.commit()
    await db.refresh(media)

    if file_type == FileType.video:
        # video metadata + thumbnail extraction is heavy: offload to celery
        try:
            from app.worker import process_video

            process_video.delay(str(media.id))
        except Exception:
            pass
    return _media_out(media)


@router.get("/{media_id}", response_model=MediaOut)
async def get_media(media_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)):
    media = await db.get(MediaFile, media_id)
    if media is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Fayl topilmadi")
    return _media_out(media)


@router.get("/{media_id}/thumbnail")
async def get_thumbnail(media_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_viewer)):
    media = await db.get(MediaFile, media_id)
    if media is None or media.thumbnail_path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Thumbnail topilmadi")
    return RedirectResponse(storage.presigned_url(media.thumbnail_path))


@router.delete("/{media_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_media(media_id: uuid.UUID, db: AsyncSession = Depends(get_db), _: Admin = Depends(require_admin)):
    media = await db.get(MediaFile, media_id)
    if media is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Fayl topilmadi")
    used = (
        await db.execute(select(func.count(PlaylistItem.id)).where(PlaylistItem.media_file_id == media_id))
    ).scalar_one()
    if used:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Fayl {used} ta pleylistda ishlatilmoqda")
    try:
        storage.delete(media.storage_path)
        if media.thumbnail_path:
            storage.delete(media.thumbnail_path)
    except Exception:
        pass  # DB row removal must not be blocked by storage hiccups
    await db.delete(media)
    await db.commit()
