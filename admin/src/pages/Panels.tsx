import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { MapPin, MonitorSmartphone, Search } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { Location, Panel } from "../api/types";
import { Card, Empty, fmtDate, Input, PageHeader, Select, Spinner, StatusDot, TableWrap } from "../components/ui";

export default function PanelsPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [locationId, setLocationId] = useState("");
  const [status, setStatus] = useState("");

  const { data: locations } = useQuery<Location[]>({
    queryKey: ["locations"],
    queryFn: async () => (await api.get("/locations/")).data,
  });
  const { data: panels, isLoading } = useQuery<Panel[]>({
    queryKey: ["panels", { search, locationId, status }],
    queryFn: async () =>
      (
        await api.get("/panels/", {
          params: {
            search: search || undefined,
            location_id: locationId || undefined,
            status: status || undefined,
          },
        })
      ).data,
    refetchInterval: 15_000,
  });

  return (
    <div>
      <PageHeader title={t("panels.title")} subtitle={t("panels.subtitle")} />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <div className="relative flex-1 sm:min-w-64">
          <Search size={15} className="absolute left-3.5 top-3 text-slate-500" />
          <Input
            placeholder={t("panels.searchPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: "2.4rem" }}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:contents">
          <Select value={locationId} onChange={(e) => setLocationId(e.target.value)} className="sm:!w-52">
            <option value="">{t("panels.allLocations")}</option>
            {locations?.map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="sm:!w-44">
            <option value="">{t("panels.allStatuses")}</option>
            <option value="online">{t("dash.online")}</option>
            <option value="offline">{t("dash.offline")}</option>
            <option value="maintenance">{t("panels.maintenance")}</option>
          </Select>
        </div>
      </div>

      {isLoading ? (
        <Spinner />
      ) : panels?.length === 0 ? (
        <Card>
          <Empty
            icon={<MonitorSmartphone size={40} />}
            text={t("panels.empty")}
          />
        </Card>
      ) : (
        <>
          {/* mobile: card list */}
          <div className="space-y-3 md:hidden">
            {panels?.map((p) => (
              <Link key={p.id} to={`/panels/${p.id}`} className="block">
                <Card className="transition hover:bg-white/[0.04]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-white">{p.name}</p>
                      <p className="truncate font-mono text-xs text-slate-500">{p.device_id.slice(0, 18)}…</p>
                    </div>
                    <StatusDot status={p.status} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                    <span>{p.location_name ?? "—"}</span>
                    <span>{fmtDate(p.last_ping)}</span>
                    {p.ip_address && <span className="font-mono">{p.ip_address}</span>}
                  </div>
                  {(p.geo_address || p.geo_city) && (
                    <p className="mt-1.5 flex items-center gap-1 text-xs text-cyan-300/80">
                      <MapPin size={11} className="shrink-0" />
                      <span className="truncate">
                        {p.geo_address ?? `${p.geo_city}${p.geo_country ? `, ${p.geo_country}` : ""}`}
                      </span>
                    </p>
                  )}
                </Card>
              </Link>
            ))}
          </div>

          {/* desktop: table */}
          <Card className="hidden !p-0 overflow-hidden md:block">
            <TableWrap minWidth={880}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/5 text-left text-xs uppercase tracking-wider text-slate-500">
                    <th className="px-5 py-3.5">{t("panels.colPanel")}</th>
                    <th className="px-5 py-3.5">{t("panels.colLocation")}</th>
                    <th className="px-5 py-3.5">{t("panels.colGeo")}</th>
                    <th className="px-5 py-3.5">{t("panels.colStatus")}</th>
                    <th className="px-5 py-3.5">{t("panels.colLastPing")}</th>
                    <th className="px-5 py-3.5">IP</th>
                    <th className="px-5 py-3.5">{t("panels.colVersion")}</th>
                  </tr>
                </thead>
                <tbody>
                  {panels?.map((p) => (
                    <tr key={p.id} className="border-b border-white/5 transition hover:bg-white/[0.03]">
                      <td className="px-5 py-3.5">
                        <Link to={`/panels/${p.id}`} className="font-semibold text-white hover:text-indigo-300">
                          {p.name}
                        </Link>
                        <p className="font-mono text-xs text-slate-500">{p.device_id.slice(0, 18)}…</p>
                      </td>
                      <td className="px-5 py-3.5 text-slate-300">{p.location_name ?? <span className="text-slate-600">—</span>}</td>
                      <td className="max-w-56 px-5 py-3.5 text-slate-300">
                        {p.geo_address || p.geo_city ? (
                          <span
                            className="flex items-center gap-1 text-cyan-300/90"
                            title={p.geo_address ?? undefined}
                          >
                            <MapPin size={12} className="shrink-0" />
                            <span className="truncate">{p.geo_address ?? p.geo_city}</span>
                          </span>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5"><StatusDot status={p.status} /></td>
                      <td className="px-5 py-3.5 text-slate-400">{fmtDate(p.last_ping)}</td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-400">{p.ip_address ?? "—"}</td>
                      <td className="px-5 py-3.5 text-slate-400">{p.app_version ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </Card>
        </>
      )}
    </div>
  );
}
