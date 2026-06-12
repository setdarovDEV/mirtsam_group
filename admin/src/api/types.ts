export type Role = "super_admin" | "admin" | "viewer";
export type PanelStatus = "online" | "offline" | "maintenance";
export type FileType = "image" | "video";
export type Transition = "fade" | "slide" | "none";
export type ScheduleType = "always" | "scheduled";
export type EventType = "connected" | "disconnected" | "content_changed" | "error";

export interface Admin {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  is_active: boolean;
  last_login: string | null;
  created_at: string;
}

export interface Location {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  description: string | null;
  is_active: boolean;
  panels_count: number;
  online_count: number;
  created_at: string;
}

export interface Panel {
  id: string;
  device_id: string;
  location_id: string | null;
  location_name: string | null;
  name: string;
  description: string | null;
  screen_width: number | null;
  screen_height: number | null;
  orientation: "landscape" | "portrait";
  status: PanelStatus;
  last_ping: string | null;
  ip_address: string | null;
  app_version: string | null;
  is_registered: boolean;
  current_media_id: string | null;
  brightness: number;
  volume: number;
  created_at: string;
  geo_lat: number | null;
  geo_lng: number | null;
  geo_city: string | null;
  geo_country: string | null;
  geo_source: "gps" | "ip" | null;
  geo_accuracy: number | null;
  geo_address: string | null;
}

export interface PanelMapItem {
  id: string;
  device_id: string;
  name: string;
  status: PanelStatus;
  ip_address: string | null;
  last_ping: string | null;
  latitude: number;
  longitude: number;
  city: string | null;
  country: string | null;
  location_name: string | null;
  source: "gps" | "ip" | null;
  accuracy: number | null;
  address: string | null;
}

export interface PanelZone {
  id: string;
  panel_id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  z_index: number;
  playlist_id: string | null;
  playlist: Playlist | null;
  created_at: string;
}

export interface MediaFile {
  id: string;
  name: string;
  file_type: FileType;
  mime_type: string;
  file_size: number;
  duration: number | null;
  width: number | null;
  height: number | null;
  created_at: string;
  url: string | null;
  thumbnail_url: string | null;
}

export interface PlaylistItem {
  id: string;
  media_file_id: string;
  order_rank: string;
  display_duration: number;
  transition_effect: Transition;
  media_file: MediaFile;
}

export interface Playlist {
  id: string;
  name: string;
  description: string | null;
  loop_mode: boolean;
  is_active: boolean;
  items_count: number;
  total_duration: number;
  created_at: string;
  items?: PlaylistItem[];
}

export interface PanelPlaylist {
  id: string;
  panel_id: string;
  playlist_id: string;
  schedule_type: ScheduleType;
  start_time: string | null;
  end_time: string | null;
  days_of_week: number[] | null;
  priority: number;
  is_active: boolean;
  playlist: Playlist;
}

export interface PanelLog {
  id: string;
  panel_id: string;
  panel_name: string | null;
  event_type: EventType;
  message: string | null;
  meta: Record<string, unknown> | null;
  created_at: string;
}

export interface DashboardStats {
  total_panels: number;
  online_panels: number;
  offline_panels: number;
  total_locations: number;
  total_media: number;
  total_playlists: number;
  content_updates_today: number;
}
