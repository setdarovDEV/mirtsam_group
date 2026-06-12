import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, MonitorSmartphone } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import type { Location, Panel } from "../api/types";
import { Card, Empty, fmtDate, PageHeader, Spinner, StatusDot } from "../components/ui";

export default function LocationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();

  const { data: location } = useQuery<Location>({
    queryKey: ["locations", id],
    queryFn: async () => (await api.get(`/locations/${id}`)).data,
  });
  const { data: panels, isLoading } = useQuery<Panel[]>({
    queryKey: ["panels", "location", id],
    queryFn: async () => (await api.get(`/locations/${id}/panels`)).data,
  });

  if (isLoading || !location) return <Spinner />;

  return (
    <div>
      <Link to="/locations" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white">
        <ArrowLeft size={15} /> {t("nav.locations")}
      </Link>
      <PageHeader
        title={location.name}
        subtitle={`${location.city ?? ""} ${location.address ? "· " + location.address : ""} — ${t("loc.panelsOnline", { online: location.online_count, total: location.panels_count })}`}
      />

      {panels?.length === 0 ? (
        <Card><Empty icon={<MonitorSmartphone size={40} />} text={t("loc.noPanelsHere")} /></Card>
      ) : (
        <div className="grid gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
          {panels?.map((p) => (
            <Link key={p.id} to={`/panels/${p.id}`}>
              <Card className="transition hover:border-indigo-400/40">
                <div className="mb-3 flex items-start justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15">
                    <MonitorSmartphone size={18} className="text-indigo-300" />
                  </div>
                  <StatusDot status={p.status} />
                </div>
                <h3 className="font-bold text-white">{p.name}</h3>
                <p className="mt-1 font-mono text-xs text-slate-500">{p.device_id}</p>
                <p className="mt-2 text-xs text-slate-400">{t("common.lastPing")}: {fmtDate(p.last_ping)}</p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
