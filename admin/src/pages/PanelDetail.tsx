import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, Moon, Pencil, Plus, RefreshCw, RotateCcw, Sun, Trash2, Volume2,
} from "lucide-react";
import { FormEvent, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, errMsg } from "../api/client";
import type { Location, Panel, PanelLog, PanelMapItem, PanelPlaylist, PanelZone, Playlist } from "../api/types";
import DeviceMap from "../components/DeviceMap";
import {
  Badge, Button, Card, fmtDate, Input, Label, Modal, PageHeader, Select, Spinner, StatusDot,
} from "../components/ui";

const ZONE_COLORS = [
  "#6366f1", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6",
  "#06b6d4", "#f97316", "#84cc16", "#ec4899", "#14b8a6",
];

type ZoneRect = { x: number; y: number; width: number; height: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

function ScreenCanvas({
  panel, zones, selectedId, onSelect, onZoneChange,
}: {
  panel: Panel;
  zones: PanelZone[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onZoneChange: (id: string, rect: ZoneRect) => void;
}) {
  const isPortrait = panel.orientation === "portrait";
  const baseW = panel.screen_width && panel.screen_height
    ? panel.screen_width
    : isPortrait ? 9 : 16;
  const baseH = panel.screen_width && panel.screen_height
    ? panel.screen_height
    : isPortrait ? 16 : 9;
  const ratio = baseW / baseH;

  const canvasRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<(ZoneRect & { id: string }) | null>(null);
  const dragRef = useRef<{
    id: string;
    mode: "move" | "resize";
    startX: number;
    startY: number;
    orig: ZoneRect;
    latest: ZoneRect;
    moved: boolean;
  } | null>(null);

  const toPct = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return {
      px: ((e.clientX - r.left) / r.width) * 100,
      py: ((e.clientY - r.top) / r.height) * 100,
    };
  };

  const startDrag = (e: React.PointerEvent, z: PanelZone, mode: "move" | "resize") => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { px, py } = toPct(e);
    const orig = { x: z.x, y: z.y, width: z.width, height: z.height };
    dragRef.current = { id: z.id, mode, startX: px, startY: py, orig, latest: orig, moved: false };
    setDraft({ id: z.id, ...orig });
  };

  const moveDrag = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const { px, py } = toPct(e);
    const dx = px - d.startX;
    const dy = py - d.startY;
    if (Math.abs(dx) > 0.7 || Math.abs(dy) > 0.7) d.moved = true;
    let { x, y, width, height } = d.orig;
    if (d.mode === "move") {
      x = clamp(Math.round(x + dx), 0, 100 - width);
      y = clamp(Math.round(y + dy), 0, 100 - height);
    } else {
      width = clamp(Math.round(width + dx), 5, 100 - x);
      height = clamp(Math.round(height + dy), 5, 100 - y);
    }
    d.latest = { x, y, width, height };
    setDraft({ id: d.id, x, y, width, height });
  };

  const endDrag = (z: PanelZone) => {
    const d = dragRef.current;
    dragRef.current = null;
    setDraft(null);
    if (!d) return;
    if (d.moved) onZoneChange(d.id, d.latest);
    else onSelect(z.id === selectedId ? null : z.id);
  };

  return (
    <div ref={canvasRef}
      className="relative w-full overflow-hidden rounded-xl border border-white/10 bg-black/60"
      style={{ paddingBottom: `${(1 / ratio) * 100}%` }}>
      <div className="absolute inset-0">
        {/* grid background */}
        <div className="absolute inset-0"
          style={{
            backgroundImage: "linear-gradient(rgba(255,255,255,0.03) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.03) 1px,transparent 1px)",
            backgroundSize: "10% 10%",
          }}
        />

        {zones.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-xs text-slate-600">no zones</span>
          </div>
        )}

        {zones.map((z, i) => {
          const color = ZONE_COLORS[i % ZONE_COLORS.length];
          const isSelected = z.id === selectedId;
          const rect = draft?.id === z.id ? draft : z;
          const dragging = draft?.id === z.id;
          return (
            <div
              key={z.id}
              onPointerDown={(e) => startDrag(e, z, "move")}
              onPointerMove={moveDrag}
              onPointerUp={() => endDrag(z)}
              onPointerCancel={() => { dragRef.current = null; setDraft(null); }}
              className={`absolute cursor-move overflow-hidden rounded ${dragging ? "" : "transition-all"}`}
              style={{
                left: `${rect.x}%`,
                top: `${rect.y}%`,
                width: `${rect.width}%`,
                height: `${rect.height}%`,
                zIndex: z.z_index + 1,
                backgroundColor: `${color}26`,
                border: `2px solid ${isSelected || dragging ? color : color + "99"}`,
                boxShadow: isSelected || dragging ? `0 0 0 2px ${color}66` : "none",
                touchAction: "none",
              }}
            >
              <span
                className="inline-block rounded-br px-1.5 py-0.5 text-[10px] font-semibold leading-tight"
                style={{ backgroundColor: color + "cc", color: "#fff" }}
              >
                {z.name}
              </span>
              {z.playlist && (
                <span className="block truncate px-1.5 py-0.5 text-[9px] text-white/70">
                  {z.playlist.name}
                </span>
              )}
              {/* resize handle (pastki-o'ng burchak) */}
              <div
                onPointerDown={(e) => startDrag(e, z, "resize")}
                onPointerMove={moveDrag}
                onPointerUp={() => endDrag(z)}
                onPointerCancel={() => { dragRef.current = null; setDraft(null); }}
                className="absolute bottom-0 right-0 h-5 w-5 cursor-se-resize"
                style={{ touchAction: "none" }}
              >
                <div className="absolute bottom-0.5 right-0.5 h-2.5 w-2.5 rounded-sm border-b-2 border-r-2"
                  style={{ borderColor: color }} />
              </div>
            </div>
          );
        })}
      </div>

      {/* screen size badge */}
      {panel.screen_width && panel.screen_height && (
        <div className="absolute bottom-2 right-2 rounded bg-black/70 px-2 py-0.5 text-[10px] font-mono text-slate-400">
          {panel.screen_width}×{panel.screen_height}
        </div>
      )}
    </div>
  );
}

// Preset: ekranni teng katakli to'rga bo'lib zona ro'yxatini hisoblaydi.
// Mavjud zonalarning pleylistlari indeks bo'yicha ko'chiriladi.
function presetZones(count: 1 | 2 | 4 | 6, isPortrait: boolean, existing: PanelZone[]) {
  let cols: number;
  let rows: number;
  if (count === 1) { cols = 1; rows = 1; }
  else if (count === 2) { cols = isPortrait ? 1 : 2; rows = isPortrait ? 2 : 1; }
  else if (count === 4) { cols = 2; rows = 2; }
  else { cols = isPortrait ? 2 : 3; rows = isPortrait ? 3 : 2; }

  const result = [];
  let i = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      result.push({
        name: `Zone ${i + 1}`,
        x: Math.round((c * 100) / cols),
        y: Math.round((r * 100) / rows),
        width: Math.round(100 / cols),
        height: Math.round(100 / rows),
        z_index: 0,
        playlist_id: existing[i]?.playlist_id ?? null,
      });
      i++;
    }
  }
  return result;
}

function RangeSlider({
  label, icon, value, onChange, onCommit, disabled,
}: {
  label: string;
  icon: React.ReactNode;
  value: number;
  onChange: (v: number) => void;
  onCommit: (v: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 text-slate-400">
          {icon} {label}
        </span>
        <span className="font-mono font-semibold text-white">{value}%</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onMouseUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        onTouchEnd={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        className="h-2 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-indigo-500 disabled:opacity-40"
      />
    </div>
  );
}

export default function PanelDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [editModal, setEditModal] = useState(false);
  const [assignModal, setAssignModal] = useState(false);
  const [zoneModal, setZoneModal] = useState<"new" | PanelZone | null>(null);
  const [editForm, setEditForm] = useState({ name: "", description: "", location_id: "", orientation: "landscape" });
  const [assign, setAssign] = useState({
    playlist_id: "", schedule_type: "always", start_time: "", end_time: "", days: [] as number[], priority: 0,
  });
  const [zoneForm, setZoneForm] = useState({ name: "Zone", x: 0, y: 0, width: 100, height: 100, z_index: 0, playlist_id: "" });
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [localBrightness, setLocalBrightness] = useState<number | null>(null);
  const [localVolume, setLocalVolume] = useState<number | null>(null);
  const [error, setError] = useState("");

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["panels"] });
    qc.invalidateQueries({ queryKey: ["panel", id] });
  };

  const { data: panel, isLoading } = useQuery<Panel>({
    queryKey: ["panel", id],
    queryFn: async () => (await api.get(`/panels/${id}`)).data,
    refetchInterval: 15000,
    select: (data) => {
      if (localBrightness === null) setLocalBrightness(data.brightness);
      if (localVolume === null) setLocalVolume(data.volume);
      return data;
    },
  });
  const { data: zones } = useQuery<PanelZone[]>({
    queryKey: ["panel", id, "zones"],
    queryFn: async () => (await api.get(`/panels/${id}/zones`)).data,
  });
  const { data: links } = useQuery<PanelPlaylist[]>({
    queryKey: ["panel", id, "playlists"],
    queryFn: async () => (await api.get(`/panels/${id}/playlists`)).data,
  });
  const { data: logs } = useQuery<PanelLog[]>({
    queryKey: ["panel", id, "logs"],
    queryFn: async () => (await api.get(`/panels/${id}/logs`, { params: { limit: 50 } })).data,
  });
  const { data: locations } = useQuery<Location[]>({
    queryKey: ["locations"],
    queryFn: async () => (await api.get("/locations/")).data,
  });
  const { data: playlists } = useQuery<Playlist[]>({
    queryKey: ["playlists"],
    queryFn: async () => (await api.get("/playlists/")).data,
  });

  const command = useMutation({
    mutationFn: (action: string) => api.post(`/panels/${id}/command`, { action }),
    onError: (e) => alert(errMsg(e)),
  });
  const setBrightness = useMutation({
    mutationFn: (level: number) => api.post(`/panels/${id}/brightness`, { level }),
  });
  const setVolume = useMutation({
    mutationFn: (level: number) => api.post(`/panels/${id}/volume`, { level }),
  });
  const update = useMutation({
    mutationFn: () =>
      api.put(`/panels/${id}`, {
        name: editForm.name,
        description: editForm.description || null,
        location_id: editForm.location_id || null,
        orientation: editForm.orientation,
      }),
    onSuccess: () => { invalidate(); setEditModal(false); },
    onError: (e) => setError(errMsg(e)),
  });
  const doAssign = useMutation({
    mutationFn: () =>
      api.post(`/panels/${id}/assign-playlist`, {
        playlist_id: assign.playlist_id,
        schedule_type: assign.schedule_type,
        start_time: assign.schedule_type === "scheduled" && assign.start_time ? assign.start_time : null,
        end_time: assign.schedule_type === "scheduled" && assign.end_time ? assign.end_time : null,
        days_of_week: assign.schedule_type === "scheduled" && assign.days.length ? assign.days : null,
        priority: assign.priority,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["panel", id, "playlists"] });
      setAssignModal(false);
    },
    onError: (e) => setError(errMsg(e)),
  });
  const unassign = useMutation({
    mutationFn: (playlistId: string) => api.delete(`/panels/${id}/playlists/${playlistId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["panel", id, "playlists"] }),
  });
  const removePanel = useMutation({
    mutationFn: () => api.delete(`/panels/${id}`),
    onSuccess: () => navigate("/panels"),
  });
  const createZone = useMutation({
    mutationFn: () =>
      api.post(`/panels/${id}/zones`, {
        name: zoneForm.name,
        x: zoneForm.x,
        y: zoneForm.y,
        width: zoneForm.width,
        height: zoneForm.height,
        z_index: zoneForm.z_index,
        playlist_id: zoneForm.playlist_id || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["panel", id, "zones"] });
      setZoneModal(null);
    },
    onError: (e) => setError(errMsg(e)),
  });
  const updateZone = useMutation({
    mutationFn: (zoneId: string) =>
      api.put(`/panels/${id}/zones/${zoneId}`, {
        name: zoneForm.name,
        x: zoneForm.x,
        y: zoneForm.y,
        width: zoneForm.width,
        height: zoneForm.height,
        z_index: zoneForm.z_index,
        playlist_id: zoneForm.playlist_id || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["panel", id, "zones"] });
      setZoneModal(null);
      setSelectedZoneId(null);
    },
    onError: (e) => setError(errMsg(e)),
  });
  const moveZone = useMutation({
    mutationFn: ({ zoneId, rect }: { zoneId: string; rect: ZoneRect }) =>
      api.put(`/panels/${id}/zones/${zoneId}`, rect),
    onMutate: async ({ zoneId, rect }) => {
      // optimistik yangilash — server javobini kutmasdan zona joyida qoladi
      await qc.cancelQueries({ queryKey: ["panel", id, "zones"] });
      qc.setQueryData<PanelZone[]>(["panel", id, "zones"], (old) =>
        old?.map((z) => (z.id === zoneId ? { ...z, ...rect } : z)),
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["panel", id, "zones"] }),
  });
  const replaceZones = useMutation({
    mutationFn: (newZones: ReturnType<typeof presetZones>) =>
      api.put(`/panels/${id}/zones`, newZones),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["panel", id, "zones"] }),
    onError: (e) => alert(errMsg(e)),
  });
  const deleteZone = useMutation({
    mutationFn: (zoneId: string) => api.delete(`/panels/${id}/zones/${zoneId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["panel", id, "zones"] });
      setZoneModal(null);
      setSelectedZoneId(null);
    },
  });

  const applyPreset = (count: 1 | 2 | 4 | 6) => {
    if ((zones?.length ?? 0) > 0 && !confirm(t("pd.splitConfirm", { count }))) return;
    replaceZones.mutate(presetZones(count, panel?.orientation === "portrait", zones ?? []));
  };

  const openNewZone = () => {
    setZoneForm({ name: `Zone ${(zones?.length ?? 0) + 1}`, x: 0, y: 0, width: 100, height: 100, z_index: 0, playlist_id: "" });
    setError("");
    setZoneModal("new");
  };

  const openEditZone = (zone: PanelZone) => {
    setZoneForm({
      name: zone.name, x: zone.x, y: zone.y,
      width: zone.width, height: zone.height,
      z_index: zone.z_index, playlist_id: zone.playlist_id ?? "",
    });
    setError("");
    setZoneModal(zone);
  };

  if (isLoading || !panel) return <Spinner />;

  const brightness = localBrightness ?? panel.brightness;
  const volume = localVolume ?? panel.volume;

  return (
    <div>
      <Link to="/panels" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white">
        <ArrowLeft size={15} /> {t("nav.panels")}
      </Link>
      <PageHeader
        title={panel.name}
        subtitle={panel.device_id}
        action={
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => {
              setEditForm({
                name: panel.name, description: panel.description ?? "",
                location_id: panel.location_id ?? "", orientation: panel.orientation,
              });
              setError("");
              setEditModal(true);
            }}>
              <Pencil size={14} className="mr-1 inline" /> {t("common.edit")}
            </Button>
            <Button variant="danger" onClick={() => confirm(t("pd.deleteConfirm")) && removePanel.mutate()}>
              <Trash2 size={14} />
            </Button>
          </div>
        }
      />

      {/* Row 1: Status + Controls */}
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        {/* Status card */}
        <Card>
          <h3 className="mb-4 text-sm font-bold text-white">{t("pd.status")}</h3>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-slate-400">{t("pd.status")}</span>
              <StatusDot status={panel.status} />
            </div>
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-slate-400">{t("pd.location")}</span>
              <span className="min-w-0 truncate text-right text-slate-200">{panel.location_name ?? "—"}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-slate-400">{t("common.lastPing")}</span>
              <span className="text-right text-slate-200">{fmtDate(panel.last_ping)}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-slate-400">IP</span>
              <span className="font-mono text-xs text-slate-200">{panel.ip_address ?? "—"}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-slate-400">{t("pd.screen")}</span>
              <span className="text-right text-slate-200">
                {panel.screen_width && panel.screen_height
                  ? <><span className="font-mono font-semibold text-indigo-300">{panel.screen_width}×{panel.screen_height}</span> · {panel.orientation}</>
                  : `— · ${panel.orientation}`}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-slate-400">{t("pd.appVersion")}</span>
              <span className="text-right text-slate-200">{panel.app_version ?? "—"}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-slate-400">{t("pd.geoLocation")}</span>
              <span className="flex min-w-0 items-center justify-end gap-1.5 text-right">
                {(panel.geo_lat != null) && (
                  <span
                    title={panel.geo_source === "gps" ? t("geo.gps") : t("geo.ip")}
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      panel.geo_source === "gps"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-amber-500/15 text-amber-300"
                    }`}
                  >
                    {panel.geo_source === "gps" ? "GPS" : "IP"}
                  </span>
                )}
                <span className="min-w-0 truncate text-cyan-300/90" title={panel.geo_address ?? undefined}>
                  {panel.geo_address
                    ?? (panel.geo_city
                      ? `${panel.geo_city}${panel.geo_country ? ", " + panel.geo_country : ""}`
                      : "—")}
                </span>
              </span>
            </div>
          </div>

          {/* IP bo'yicha aniqlangan joylashuv — kichik xarita */}
          {panel.geo_lat != null && panel.geo_lng != null && (
            <div className="mt-4">
              <DeviceMap
                className="h-44"
                devices={[{
                  id: panel.id,
                  device_id: panel.device_id,
                  name: panel.name,
                  status: panel.status,
                  ip_address: panel.ip_address,
                  last_ping: panel.last_ping,
                  latitude: panel.geo_lat,
                  longitude: panel.geo_lng,
                  city: panel.geo_city,
                  country: panel.geo_country,
                  location_name: panel.location_name,
                  source: panel.geo_source,
                  accuracy: panel.geo_accuracy,
                  address: panel.geo_address,
                } satisfies PanelMapItem]}
              />
            </div>
          )}

          <h3 className="mb-3 mt-6 text-sm font-bold text-white">{t("pd.commands")}</h3>
          <div className="grid grid-cols-3 gap-2">
            <Button variant="ghost" onClick={() => command.mutate("reboot")} disabled={command.isPending}>
              <RotateCcw size={14} className="mx-auto" /><span className="mt-1 block text-[10px]">Reboot</span>
            </Button>
            <Button variant="ghost" onClick={() => command.mutate("refresh")} disabled={command.isPending}>
              <RefreshCw size={14} className="mx-auto" /><span className="mt-1 block text-[10px]">Refresh</span>
            </Button>
            <Button variant="ghost" onClick={() => command.mutate("sleep")} disabled={command.isPending}>
              <Moon size={14} className="mx-auto" /><span className="mt-1 block text-[10px]">Sleep</span>
            </Button>
          </div>
        </Card>

        {/* Controls card: brightness + volume */}
        <Card>
          <h3 className="mb-5 text-sm font-bold text-white">{t("pd.controls")}</h3>
          <div className="space-y-6">
            <RangeSlider
              label={t("pd.brightness")}
              icon={<Sun size={14} />}
              value={brightness}
              onChange={setLocalBrightness}
              onCommit={(v) => setBrightness.mutate(v)}
              disabled={setBrightness.isPending}
            />
            <RangeSlider
              label={t("pd.volume")}
              icon={<Volume2 size={14} />}
              value={volume}
              onChange={setLocalVolume}
              onCommit={(v) => setVolume.mutate(v)}
              disabled={setVolume.isPending}
            />
          </div>
        </Card>
      </div>

      {/* Row 2: Screen layout designer */}
      <Card className="mb-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">{t("pd.screenLayout")}</h3>
            {panel.screen_width && panel.screen_height && (
              <p className="mt-0.5 text-xs text-slate-500">
                {panel.screen_width}×{panel.screen_height}px · {panel.orientation}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* preset bo'lish: 1 / 2 / 4 / 6 */}
            <div className="flex items-center gap-1 rounded-xl bg-white/5 p-1">
              <span className="px-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                {t("pd.splitInto")}
              </span>
              {([1, 2, 4, 6] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={replaceZones.isPending}
                  onClick={() => applyPreset(n)}
                  title={n === 1 ? t("pd.fullScreen") : `${n}`}
                  className="rounded-lg px-2.5 py-1 text-xs font-bold text-slate-300 transition hover:bg-indigo-500 hover:text-white disabled:opacity-40"
                >
                  {n === 1 ? "1×" : n}
                </button>
              ))}
            </div>
            <Button className="!px-3 !py-1.5 text-xs" onClick={openNewZone}>
              <Plus size={13} className="mr-1 inline" /> {t("pd.addZone")}
            </Button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {/* Canvas */}
          <div className="lg:col-span-2">
            {panel ? (
              <>
                <ScreenCanvas
                  panel={panel}
                  zones={zones ?? []}
                  selectedId={selectedZoneId}
                  onSelect={(zid) => {
                    setSelectedZoneId(zid);
                    if (zid) {
                      const z = zones?.find((z) => z.id === zid);
                      if (z) openEditZone(z);
                    }
                  }}
                  onZoneChange={(zoneId, rect) => moveZone.mutate({ zoneId, rect })}
                />
                {(zones?.length ?? 0) > 0 && (
                  <p className="mt-2 text-[11px] text-slate-500">{t("pd.dragHint")}</p>
                )}
              </>
            ) : null}
          </div>

          {/* Zone list */}
          <div>
            {!zones?.length && (
              <p className="rounded-xl bg-white/[0.03] px-4 py-8 text-center text-xs text-slate-500">
                {t("pd.noZones")}
              </p>
            )}
            <div className="space-y-2">
              {zones?.map((z, i) => {
                const color = ZONE_COLORS[i % ZONE_COLORS.length];
                return (
                  <div
                    key={z.id}
                    onClick={() => openEditZone(z)}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 transition hover:bg-white/[0.04] ${selectedZoneId === z.id ? "bg-white/[0.06] ring-1 ring-white/10" : ""}`}
                  >
                    <div className="h-8 w-8 shrink-0 rounded-lg" style={{ backgroundColor: color + "33", border: `2px solid ${color}` }} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-white">{z.name}</p>
                      <p className="text-[10px] text-slate-500">
                        {z.x.toFixed(0)}%,{z.y.toFixed(0)}% · {z.width.toFixed(0)}×{z.height.toFixed(0)}%
                      </p>
                      {z.playlist && <p className="truncate text-[10px] text-indigo-400">{z.playlist.name}</p>}
                    </div>
                    <Pencil size={12} className="shrink-0 text-slate-600" />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </Card>

      {/* Row 3: Playlists + Logs */}
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-white">{t("pd.assignedPlaylists")}</h3>
          <Button className="!px-3 !py-1.5 text-xs" onClick={() => { setError(""); setAssignModal(true); }}>
            <Plus size={13} className="mr-1 inline" /> {t("pd.assign")}
          </Button>
        </div>
        <div className="space-y-2">
          {links?.length === 0 && <p className="py-6 text-center text-sm text-slate-500">{t("pd.noPlaylists")}</p>}
          {links?.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-4 py-3">
              <div className="min-w-0">
                <Link to={`/playlists/${l.playlist_id}`} className="text-sm font-semibold text-white hover:text-indigo-300">
                  {l.playlist.name}
                </Link>
                <p className="mt-0.5 text-xs text-slate-500">
                  {l.schedule_type === "always"
                    ? t("pd.always")
                    : `${l.start_time ?? ""}–${l.end_time ?? ""} · ${(l.days_of_week ?? []).map((d) => t(`day.${d}`)).join(", ") || t("pd.everyDay")}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="indigo">P{l.priority}</Badge>
                <Button variant="danger" className="!px-2 !py-1.5" onClick={() => unassign.mutate(l.playlist_id)}>
                  <Trash2 size={12} />
                </Button>
              </div>
            </div>
          ))}
        </div>

        <h3 className="mb-3 mt-6 text-sm font-bold text-white">{t("pd.logs")}</h3>
        <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
          {logs?.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg px-3 py-1.5 text-xs hover:bg-white/[0.03]">
              <span className={`font-mono font-semibold ${l.event_type === "error" ? "text-rose-300" : l.event_type === "connected" ? "text-emerald-300" : "text-slate-300"}`}>
                {l.event_type}
              </span>
              <span className="min-w-0 flex-1 basis-40 break-words text-slate-400">{l.message}</span>
              <span className="whitespace-nowrap text-slate-600">{fmtDate(l.created_at)}</span>
            </div>
          ))}
        </div>
      </Card>

      {/* Edit panel modal */}
      <Modal open={editModal} title={t("pd.editTitle")} onClose={() => setEditModal(false)}>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); update.mutate(); }} className="space-y-4">
          <div><Label>{t("common.name")}</Label><Input required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} /></div>
          <div>
            <Label>{t("pd.location")}</Label>
            <Select value={editForm.location_id} onChange={(e) => setEditForm({ ...editForm, location_id: e.target.value })}>
              <option value="">{t("pd.unassigned")}</option>
              {locations?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </Select>
          </div>
          <div>
            <Label>{t("pd.orientation")}</Label>
            <Select value={editForm.orientation} onChange={(e) => setEditForm({ ...editForm, orientation: e.target.value })}>
              <option value="landscape">Landscape</option>
              <option value="portrait">Portrait</option>
            </Select>
          </div>
          <div><Label>{t("common.description")}</Label><Input value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} /></div>
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <Button type="submit" disabled={update.isPending} className="w-full">{t("common.save")}</Button>
        </form>
      </Modal>

      {/* Assign playlist modal */}
      <Modal open={assignModal} title={t("pd.assignTitle")} onClose={() => setAssignModal(false)}>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); doAssign.mutate(); }} className="space-y-4">
          <div>
            <Label>{t("pd.playlist")} *</Label>
            <Select required value={assign.playlist_id} onChange={(e) => setAssign({ ...assign, playlist_id: e.target.value })}>
              <option value="">{t("pd.choose")}</option>
              {playlists?.map((p) => <option key={p.id} value={p.id}>{p.name} ({t("pd.itemsCount", { count: p.items_count })})</option>)}
            </Select>
          </div>
          <div>
            <Label>{t("pd.scheduleType")}</Label>
            <Select value={assign.schedule_type} onChange={(e) => setAssign({ ...assign, schedule_type: e.target.value })}>
              <option value="always">{t("pd.always")}</option>
              <option value="scheduled">{t("pd.scheduled")}</option>
            </Select>
          </div>
          {assign.schedule_type === "scheduled" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>{t("pd.start")}</Label><Input type="time" value={assign.start_time} onChange={(e) => setAssign({ ...assign, start_time: e.target.value })} /></div>
                <div><Label>{t("pd.end")}</Label><Input type="time" value={assign.end_time} onChange={(e) => setAssign({ ...assign, end_time: e.target.value })} /></div>
              </div>
              <div>
                <Label>{t("pd.weekdays")}</Label>
                <div className="flex gap-1.5">
                  {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() =>
                        setAssign({
                          ...assign,
                          days: assign.days.includes(i) ? assign.days.filter((x) => x !== i) : [...assign.days, i],
                        })
                      }
                      className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
                        assign.days.includes(i) ? "bg-indigo-500 text-white" : "bg-white/5 text-slate-400 hover:bg-white/10"
                      }`}
                    >
                      {t(`day.${i}`)}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          <div>
            <Label>{t("pd.priority")}</Label>
            <Input type="number" value={assign.priority} onChange={(e) => setAssign({ ...assign, priority: Number(e.target.value) })} />
          </div>
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <Button type="submit" disabled={doAssign.isPending || !assign.playlist_id} className="w-full">{t("pd.assign")}</Button>
        </form>
      </Modal>

      {/* Zone create/edit modal */}
      <Modal
        open={zoneModal !== null}
        title={zoneModal === "new" ? t("pd.zoneTitle") : t("pd.editZone")}
        onClose={() => { setZoneModal(null); setSelectedZoneId(null); }}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (zoneModal === "new") createZone.mutate();
            else updateZone.mutate((zoneModal as PanelZone).id);
          }}
          className="space-y-4"
        >
          <div>
            <Label>{t("pd.zoneName")}</Label>
            <Input required value={zoneForm.name} onChange={(e) => setZoneForm({ ...zoneForm, name: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>{t("pd.zoneX")}</Label>
              <Input type="number" min={0} max={99} value={zoneForm.x}
                onChange={(e) => setZoneForm({ ...zoneForm, x: Number(e.target.value) })} />
            </div>
            <div>
              <Label>{t("pd.zoneY")}</Label>
              <Input type="number" min={0} max={99} value={zoneForm.y}
                onChange={(e) => setZoneForm({ ...zoneForm, y: Number(e.target.value) })} />
            </div>
            <div>
              <Label>{t("pd.zoneW")}</Label>
              <Input type="number" min={1} max={100} value={zoneForm.width}
                onChange={(e) => setZoneForm({ ...zoneForm, width: Number(e.target.value) })} />
            </div>
            <div>
              <Label>{t("pd.zoneH")}</Label>
              <Input type="number" min={1} max={100} value={zoneForm.height}
                onChange={(e) => setZoneForm({ ...zoneForm, height: Number(e.target.value) })} />
            </div>
          </div>
          <div>
            <Label>{t("pd.zonePlaylist")}</Label>
            <Select value={zoneForm.playlist_id} onChange={(e) => setZoneForm({ ...zoneForm, playlist_id: e.target.value })}>
              <option value="">{t("pd.zoneNone")}</option>
              {playlists?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
          <div>
            <Label>{t("pd.zoneLayer")}</Label>
            <Input type="number" min={0} value={zoneForm.z_index}
              onChange={(e) => setZoneForm({ ...zoneForm, z_index: Number(e.target.value) })} />
          </div>
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" disabled={createZone.isPending || updateZone.isPending} className="flex-1">
              {t("common.save")}
            </Button>
            {zoneModal !== "new" && (
              <Button
                type="button"
                variant="danger"
                onClick={() => confirm(t("pd.zoneDelete") + "?") && deleteZone.mutate((zoneModal as PanelZone).id)}
                disabled={deleteZone.isPending}
              >
                <Trash2 size={14} />
              </Button>
            )}
          </div>
        </form>
      </Modal>
    </div>
  );
}
