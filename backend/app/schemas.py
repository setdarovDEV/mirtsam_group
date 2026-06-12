import uuid
from datetime import datetime, time

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.models import (
    AdminRole,
    FileType,
    Orientation,
    PanelEventType,
    PanelStatus,
    ScheduleType,
    TransitionEffect,
)


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------- Auth ----------
class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class RefreshRequest(BaseModel):
    refresh_token: str


# ---------- Admin ----------
class AdminBase(BaseModel):
    email: EmailStr
    full_name: str
    role: AdminRole = AdminRole.admin


class AdminCreate(AdminBase):
    password: str = Field(min_length=8)


class AdminUpdate(BaseModel):
    full_name: str | None = None
    role: AdminRole | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=8)


class AdminOut(ORMModel, AdminBase):
    id: uuid.UUID
    is_active: bool
    last_login: datetime | None
    created_at: datetime


# ---------- Location ----------
class LocationBase(BaseModel):
    name: str
    address: str | None = None
    city: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    description: str | None = None
    is_active: bool = True


class LocationCreate(LocationBase):
    pass


class LocationUpdate(BaseModel):
    name: str | None = None
    address: str | None = None
    city: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    description: str | None = None
    is_active: bool | None = None


class LocationOut(ORMModel, LocationBase):
    id: uuid.UUID
    created_at: datetime
    updated_at: datetime
    panels_count: int = 0
    online_count: int = 0


# ---------- Panel ----------
class PanelRegister(BaseModel):
    device_id: str = Field(min_length=8, max_length=100)
    model: str | None = None
    os_version: str | None = None
    screen_width: int | None = None
    screen_height: int | None = None
    app_version: str | None = None


class PanelRegisterOut(BaseModel):
    panel_id: uuid.UUID
    device_id: str
    device_secret: str
    ws_path: str
    kiosk_password_hash: str


class PanelUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    location_id: uuid.UUID | None = None
    orientation: Orientation | None = None
    status: PanelStatus | None = None


class PanelOut(ORMModel):
    id: uuid.UUID
    device_id: str
    location_id: uuid.UUID | None
    name: str
    description: str | None
    screen_width: int | None
    screen_height: int | None
    orientation: Orientation
    status: PanelStatus
    last_ping: datetime | None
    ip_address: str | None
    app_version: str | None
    is_registered: bool
    registered_at: datetime | None
    current_media_id: uuid.UUID | None
    brightness: int
    volume: int
    created_at: datetime
    location_name: str | None = None
    geo_lat: float | None = None
    geo_lng: float | None = None
    geo_city: str | None = None
    geo_country: str | None = None
    geo_source: str | None = None
    geo_accuracy: float | None = None
    geo_address: str | None = None


class PanelMapOut(BaseModel):
    id: uuid.UUID
    device_id: str
    name: str
    status: PanelStatus
    ip_address: str | None
    last_ping: datetime | None
    latitude: float
    longitude: float
    city: str | None
    country: str | None
    location_name: str | None = None
    source: str | None = None
    accuracy: float | None = None
    address: str | None = None


class PanelCommand(BaseModel):
    action: str = Field(pattern="^(reboot|refresh|sleep|wake)$")


class VolumeCommand(BaseModel):
    level: int = Field(ge=0, le=100)


class BrightnessCommand(BaseModel):
    level: int = Field(ge=0, le=100)


class PanelZoneCreate(BaseModel):
    name: str = Field(default="Zone", max_length=100)
    x: float = Field(default=0, ge=0, le=100)
    y: float = Field(default=0, ge=0, le=100)
    width: float = Field(default=100, ge=1, le=100)
    height: float = Field(default=100, ge=1, le=100)
    z_index: int = Field(default=0, ge=0)
    playlist_id: uuid.UUID | None = None


class PanelZoneUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=100)
    x: float | None = Field(default=None, ge=0, le=100)
    y: float | None = Field(default=None, ge=0, le=100)
    width: float | None = Field(default=None, ge=1, le=100)
    height: float | None = Field(default=None, ge=1, le=100)
    z_index: int | None = Field(default=None, ge=0)
    playlist_id: uuid.UUID | None = None


class PanelZoneOut(ORMModel):
    id: uuid.UUID
    panel_id: uuid.UUID
    name: str
    x: float
    y: float
    width: float
    height: float
    z_index: int
    playlist_id: uuid.UUID | None
    playlist: "PlaylistOut | None" = None
    created_at: datetime


# ---------- Media ----------
class MediaOut(ORMModel):
    id: uuid.UUID
    name: str
    file_type: FileType
    mime_type: str
    file_size: int
    duration: float | None
    width: int | None
    height: int | None
    created_at: datetime
    url: str | None = None
    thumbnail_url: str | None = None


# ---------- Playlist ----------
class PlaylistItemCreate(BaseModel):
    media_file_id: uuid.UUID
    display_duration: int = Field(default=10, ge=1, le=3600)
    transition_effect: TransitionEffect = TransitionEffect.fade


class PlaylistItemOut(ORMModel):
    id: uuid.UUID
    media_file_id: uuid.UUID
    order_rank: str
    display_duration: int
    transition_effect: TransitionEffect
    media_file: MediaOut


class PlaylistBase(BaseModel):
    name: str
    description: str | None = None
    loop_mode: bool = True
    is_active: bool = True


class PlaylistCreate(PlaylistBase):
    pass


class PlaylistUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    loop_mode: bool | None = None
    is_active: bool | None = None


class PlaylistOut(ORMModel, PlaylistBase):
    id: uuid.UUID
    created_at: datetime
    updated_at: datetime
    items_count: int = 0
    total_duration: float = 0


class PlaylistDetailOut(PlaylistOut):
    items: list[PlaylistItemOut] = []


class ReorderRequest(BaseModel):
    item_id: uuid.UUID
    after_item_id: uuid.UUID | None = None  # None => move to the very top


# ---------- Panel-Playlist assignment ----------
class AssignPlaylistRequest(BaseModel):
    playlist_id: uuid.UUID
    schedule_type: ScheduleType = ScheduleType.always
    start_time: time | None = None
    end_time: time | None = None
    days_of_week: list[int] | None = Field(default=None)
    priority: int = 0


class PanelPlaylistOut(ORMModel):
    id: uuid.UUID
    panel_id: uuid.UUID
    playlist_id: uuid.UUID
    schedule_type: ScheduleType
    start_time: time | None
    end_time: time | None
    days_of_week: list[int] | None
    priority: int
    is_active: bool
    playlist: PlaylistOut


# ---------- Logs ----------
class PanelLogOut(ORMModel):
    id: uuid.UUID
    panel_id: uuid.UUID
    event_type: PanelEventType
    message: str | None
    meta: dict | None = None
    created_at: datetime
    panel_name: str | None = None


# ---------- Dashboard ----------
class DashboardStats(BaseModel):
    total_panels: int
    online_panels: int
    offline_panels: int
    total_locations: int
    total_media: int
    total_playlists: int
    content_updates_today: int


class PageMeta(BaseModel):
    total: int
    page: int
    size: int
