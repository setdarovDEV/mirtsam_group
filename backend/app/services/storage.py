import io
import uuid
from datetime import timedelta

from minio import Minio

from app.core.config import settings


class StorageService:
    """MinIO/S3 wrapper. Internal endpoint is used for uploads, the public
    endpoint for presigned URLs handed to browsers and panels."""

    def __init__(self) -> None:
        self._internal = Minio(
            settings.MINIO_ENDPOINT,
            access_key=settings.MINIO_ACCESS_KEY,
            secret_key=settings.MINIO_SECRET_KEY,
            secure=False,  # internal docker-network endpoint never uses TLS
        )
        # region is pinned so presigning never probes the public endpoint,
        # which is unreachable from inside the docker network
        self._public = Minio(
            settings.MINIO_PUBLIC_ENDPOINT,
            access_key=settings.MINIO_ACCESS_KEY,
            secret_key=settings.MINIO_SECRET_KEY,
            secure=settings.MINIO_SECURE,
            region="us-east-1",
        )
        self.bucket = settings.MINIO_BUCKET

    def ensure_bucket(self) -> None:
        if not self._internal.bucket_exists(self.bucket):
            self._internal.make_bucket(self.bucket)

    def upload(self, data: bytes, content_type: str, prefix: str, ext: str) -> str:
        path = f"{prefix}/{uuid.uuid4().hex}{ext}"
        self._internal.put_object(
            self.bucket, path, io.BytesIO(data), length=len(data), content_type=content_type
        )
        return path

    def delete(self, path: str) -> None:
        self._internal.remove_object(self.bucket, path)

    def presigned_url(self, path: str) -> str:
        return self._public.presigned_get_object(
            self.bucket, path, expires=timedelta(hours=settings.PRESIGNED_URL_EXPIRE_HOURS)
        )

    def get(self, path: str) -> bytes:
        resp = self._internal.get_object(self.bucket, path)
        try:
            return resp.read()
        finally:
            resp.close()
            resp.release_conn()


storage = StorageService()
