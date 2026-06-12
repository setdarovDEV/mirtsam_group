import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Activity, Image, ListVideo, MapPin, MonitorSmartphone, Wifi, WifiOff } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { api } from "../api/client";
import type { DashboardStats, Panel, PanelLog } from "../api/types";
import { Card, fmtDate, PageHeader, Spinner, StatusDot } from "../components/ui";
import { useAdminSocket, WsEvent } from "../lib/ws";

function StatCard({ icon, label, value, accent }: { icon: React.ReactNode; label: string; value: number; accent: string }) {
  return (
    <Card className="flex items-center gap-3 sm:gap-4">
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:h-12 sm:w-12 ${accent}`}>{icon}</div>
      <div className="min-w-0">
        <p className="text-xl font-extrabold text-white sm:text-2xl">{value}</p>
        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400 sm:text-xs">{label}</p>
      </div>
    </Card>
  );
}

export default function DashboardPage() {
  const { t } = useTranslation();
  const [liveEvents, setLiveEvents] = useState<WsEvent[]>([]);
  useAdminSocket((e) => setLiveEvents((prev) => [e, ...prev].slice(0, 8)));

  const { data: stats } = useQuery<DashboardStats>({
    queryKey: ["stats"],
    queryFn: async () => (await api.get("/dashboard/stats")).data,
    refetchInterval: 30000,
  });
  const { data: panels } = useQuery<Panel[]>({
    queryKey: ["panels"],
    queryFn: async () => (await api.get("/panels/")).data,
  });
  const { data: logs } = useQuery<PanelLog[]>({
    queryKey: ["logs", "recent"],
    queryFn: async () => (await api.get("/logs", { params: { limit: 10 } })).data,
    refetchInterval: 20000,
  });

  if (!stats) return <Spinner />;

  const pie = [
    { name: t("dash.online"), value: stats.online_panels, color: "#34d399" },
    { name: t("dash.offline"), value: stats.offline_panels, color: "#fb7185" },
  ];

  return (
    <div>
      <PageHeader title={t("dash.title")} subtitle={t("dash.subtitle")} />

      <div className="mb-4 grid grid-cols-2 gap-3 sm:mb-6 sm:gap-4 lg:grid-cols-4">
        <StatCard icon={<MonitorSmartphone size={20} className="text-indigo-300" />} label={t("dash.totalPanels")} value={stats.total_panels} accent="bg-indigo-500/15" />
        <StatCard icon={<Wifi size={20} className="text-emerald-300" />} label={t("dash.online")} value={stats.online_panels} accent="bg-emerald-500/15" />
        <StatCard icon={<WifiOff size={20} className="text-rose-300" />} label={t("dash.offline")} value={stats.offline_panels} accent="bg-rose-500/15" />
        <StatCard icon={<Activity size={20} className="text-cyan-300" />} label={t("dash.todayUpdates")} value={stats.content_updates_today} accent="bg-cyan-500/15" />
      </div>

      <div className="grid gap-3 sm:gap-4 lg:grid-cols-3">
        <Card>
          <h3 className="mb-3 text-sm font-bold text-white">{t("dash.panelStatus")}</h3>
          {stats.total_panels === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">{t("dash.noPanels")}</p>
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie data={pie} dataKey="value" innerRadius={55} outerRadius={80} paddingAngle={4} strokeWidth={0}>
                  {pie.map((p) => (
                    <Cell key={p.name} fill={p.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ background: "#111a2e", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          )}
          <div className="mt-2 flex justify-center gap-6 text-xs">
            <span className="flex items-center gap-1.5 text-emerald-300"><span className="h-2 w-2 rounded-full bg-emerald-400" /> {t("dash.online")}</span>
            <span className="flex items-center gap-1.5 text-rose-300"><span className="h-2 w-2 rounded-full bg-rose-400" /> {t("dash.offline")}</span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/5 pt-4 text-center">
            {[
              { icon: <MapPin size={14} />, v: stats.total_locations, l: t("dash.locations") },
              { icon: <Image size={14} />, v: stats.total_media, l: t("dash.media") },
              { icon: <ListVideo size={14} />, v: stats.total_playlists, l: t("dash.playlists") },
            ].map((s) => (
              <div key={s.l}>
                <p className="flex items-center justify-center gap-1 text-lg font-bold text-white">{s.icon}{s.v}</p>
                <p className="text-[10px] uppercase tracking-wider text-slate-500">{s.l}</p>
              </div>
            ))}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <h3 className="mb-3 text-sm font-bold text-white">{t("dash.panels")}</h3>
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {(panels ?? []).map((p) => (
              <Link key={p.id} to={`/panels/${p.id}`} className="flex items-center justify-between rounded-xl bg-white/[0.03] px-4 py-3 hover:bg-white/[0.07] transition">
                <div>
                  <p className="text-sm font-semibold text-slate-200">{p.name}</p>
                  <p className="text-xs text-slate-500">{p.location_name ?? t("dash.noLocation")} · {fmtDate(p.last_ping)}</p>
                </div>
                <StatusDot status={p.status} />
              </Link>
            ))}
            {panels?.length === 0 && <p className="py-10 text-center text-sm text-slate-500">{t("dash.noRegisteredPanels")}</p>}
          </div>
        </Card>
      </div>

      <Card className="mt-4">
        <h3 className="mb-3 text-sm font-bold text-white">{t("dash.recentEvents")}</h3>
        <div className="space-y-1.5">
          {liveEvents.map((e, i) => (
            <div key={`live-${i}`} className="flex items-start gap-3 rounded-lg bg-indigo-500/10 px-3 py-2 text-xs">
              <span className="shrink-0 font-mono font-semibold text-indigo-300">{e.event}</span>
              <span className="min-w-0 break-all text-slate-400">{JSON.stringify(e.payload)}</span>
            </div>
          ))}
          {(logs ?? []).map((l) => (
            <div key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg px-3 py-2 text-xs hover:bg-white/[0.03]">
              <span className={`font-mono font-semibold ${l.event_type === "error" ? "text-rose-300" : l.event_type === "connected" ? "text-emerald-300" : "text-slate-300"}`}>
                {l.event_type}
              </span>
              <span className="min-w-0 flex-1 basis-40 break-words text-slate-400">{l.panel_name ?? "—"} · {l.message}</span>
              <span className="whitespace-nowrap text-slate-600">{fmtDate(l.created_at)}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
