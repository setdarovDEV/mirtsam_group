import enum
import uuid
from datetime import datetime, time

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    Time,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDMixin


class AdminRole(str, enum.Enum):
    super_admin = "super_admin"
    admin = "admin"
    viewer = "viewer"


class PanelStatus(str, enum.Enum):
    online = "online"
    offline = "offline"
    maintenance = "maintenance"


class Orientation(str, enum.Enum):
    landscape = "landscape"
    portrait = "portrait"


class FileType(str, enum.Enum):
    image = "image"
    video = "video"


class TransitionEffect(str, enum.Enum):
    fade = "fade"
    slide = "slide"
    none = "none"


class ScheduleType(str, enum.Enum):
    always = "always"
    scheduled = "scheduled"


class PanelEventType(str, enum.Enum):
    connected = "connected"
    disconnected = "disconnected"
    content_changed = "content_changed"
    error = "error"


class Admin(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "admins"

    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    hashed_password: Mapped[str] = mapped_column(Text)
    full_name: Mapped[str] = mapped_column(String(200))
    role: Mapped[AdminRole] = mapped_column(Enum(AdminRole), default=AdminRole.admin)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_login: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Location(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "locations"

    name: Mapped[str] = mapped_column(String(200))
    address: Mapped[str | None] = mapped_column(Text)
    city: Mapped[str | None] = mapped_column(String(100), index=True)
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    description: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    panels: Mapped[list["Panel"]] = relationship(back_populates="location")


class Panel(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "panels"

    device_id: Mapped[str] = mapped_column(String(100), unique=True, index=True)
    location_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("locations.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(200), default="Yangi panel")
    description: Mapped[str | None] = mapped_column(Text)
    screen_width: Mapped[int | None] = mapped_column(Integer)
    screen_height: Mapped[int | None] = mapped_column(Integer)
    orientation: Mapped[Orientation] = mapped_column(Enum(Orientation), default=Orientation.landscape)
    status: Mapped[PanelStatus] = mapped_column(Enum(PanelStatus), default=PanelStatus.offline, index=True)
    last_ping: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ip_address: Mapped[str | None] = mapped_column(String(50))
    app_version: Mapped[str | None] = mapped_column(String(20))
    is_registered: Mapped[bool] = mapped_column(Boolean, default=False)
    registered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Geolokatsiya: 'gps' — qurilmaning o'zi yuborgan aniq koordinata,
    # 'ip' — IP manzildan taxminiy (faqat gps bo'lmaganda yoziladi)
    geo_lat: Mapped[float | None] = mapped_column(Float)
    geo_lng: Mapped[float | None] = mapped_column(Float)
    geo_city: Mapped[str | None] = mapped_column(String(100))
    geo_country: Mapped[str | None] = mapped_column(String(100))
    geo_source: Mapped[str | None] = mapped_column(String(10))
    geo_accuracy: Mapped[float | None] = mapped_column(Float)
    geo_address: Mapped[str | None] = mapped_column(Text)
    current_media_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    brightness: Mapped[int] = mapped_column(Integer, default=100)
    volume: Mapped[int] = mapped_column(Integer, default=50)

    location: Mapped[Location | None] = relationship(back_populates="panels")
    playlist_links: Mapped[list["PanelPlaylist"]] = relationship(
        back_populates="panel", cascade="all, delete-orphan"
    )
    logs: Mapped[list["PanelLog"]] = relationship(back_populates="panel", cascade="all, delete-orphan")
    zones: Mapped[list["PanelZone"]] = relationship(
        back_populates="panel", cascade="all, delete-orphan", order_by="PanelZone.z_index"
    )


class MediaFile(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "media_files"

    name: Mapped[str] = mapped_column(String(200))
    file_type: Mapped[FileType] = mapped_column(Enum(FileType), index=True)
    mime_type: Mapped[str] = mapped_column(String(100))
    file_size: Mapped[int] = mapped_column(BigInteger)
    duration: Mapped[float | None] = mapped_column(Float)
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    storage_path: Mapped[str] = mapped_column(Text)
    thumbnail_path: Mapped[str | None] = mapped_column(Text)
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("admins.id", ondelete="SET NULL"))


class Playlist(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "playlists"

    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    loop_mode: Mapped[bool] = mapped_column(Boolean, default=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("admins.id", ondelete="SET NULL"))

    items: Mapped[list["PlaylistItem"]] = relationship(
        back_populates="playlist", cascade="all, delete-orphan", order_by="PlaylistItem.order_rank"
    )


class PlaylistItem(Base, UUIDMixin):
    __tablename__ = "playlist_items"

    playlist_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("playlists.id", ondelete="CASCADE"), index=True)
    media_file_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("media_files.id", ondelete="CASCADE"))
    # LexoRank-style fractional ordering key: reorders touch a single row
    # instead of rewriting every order_index in the playlist.
    order_rank: Mapped[str] = mapped_column(String(64), index=True)
    display_duration: Mapped[int] = mapped_column(Integer, default=10)
    transition_effect: Mapped[TransitionEffect] = mapped_column(
        Enum(TransitionEffect), default=TransitionEffect.fade
    )

    playlist: Mapped[Playlist] = relationship(back_populates="items")
    media_file: Mapped[MediaFile] = relationship(lazy="joined")


class PanelPlaylist(Base, UUIDMixin):
    __tablename__ = "panel_playlists"
    __table_args__ = (UniqueConstraint("panel_id", "playlist_id", name="uq_panel_playlist"),)

    panel_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("panels.id", ondelete="CASCADE"), index=True)
    playlist_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("playlists.id", ondelete="CASCADE"))
    schedule_type: Mapped[ScheduleType] = mapped_column(Enum(ScheduleType), default=ScheduleType.always)
    start_time: Mapped[time | None] = mapped_column(Time)
    end_time: Mapped[time | None] = mapped_column(Time)
    days_of_week: Mapped[list[int] | None] = mapped_column(ARRAY(Integer))
    priority: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    panel: Mapped[Panel] = relationship(back_populates="playlist_links")
    playlist: Mapped[Playlist] = relationship(lazy="joined")


class PanelLog(Base, UUIDMixin):
    __tablename__ = "panel_logs"

    panel_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("panels.id", ondelete="CASCADE"), index=True)
    event_type: Mapped[PanelEventType] = mapped_column(Enum(PanelEventType), index=True)
    message: Mapped[str | None] = mapped_column(Text)
    meta: Mapped[dict | None] = mapped_column("metadata", JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)

    panel: Mapped[Panel] = relationship(back_populates="logs")


class PanelZone(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "panel_zones"

    panel_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("panels.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100), default="Zone")
    x: Mapped[float] = mapped_column(Float, default=0)
    y: Mapped[float] = mapped_column(Float, default=0)
    width: Mapped[float] = mapped_column(Float, default=100)
    height: Mapped[float] = mapped_column(Float, default=100)
    z_index: Mapped[int] = mapped_column(Integer, default=0)
    playlist_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("playlists.id", ondelete="SET NULL"))

    panel: Mapped[Panel] = relationship(back_populates="zones")
    playlist: Mapped["Playlist | None"] = relationship(lazy="joined")


class Setting(Base):
    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
