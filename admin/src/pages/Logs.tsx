import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Download, ScrollText } from "lucide-react";
import { useState } from "react";
import { api } from "../api/client";
import type { PanelLog } from "../api/types";
import { Badge, Button, Card, Empty, fmtDate, PageHeader, Select, Spinner, TableWrap } from "../components/ui";

const EVENT_TONE = { connected: "green", disconnected: "red", content_changed: "indigo", error: "amber" } as const;

export default function LogsPage() {
  const { t } = useTranslation();
  const [eventType, setEventType] = useState("");
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 50;

  const { data: logs, isLoading } = useQuery<PanelLog[]>({
    queryKey: ["logs", { eventType, page }],
    queryFn: async () =>
      (
        await api.get("/logs", {
          params: { event_type: eventType || undefined, limit: PAGE_SIZE, offset: page * PAGE_SIZE },
        })
      ).data,
    refetchInterval: 15000,
  });

  const exportCsv = () => {
    const rows = [[t("logs.colTime"), t("logs.colPanel"), t("logs.colEvent"), t("logs.colMessage")]];
    (logs ?? []).forEach((l) => rows.push([l.created_at, l.panel_name ?? "", l.event_type, l.message ?? ""]));
    const csv = rows.map((r) => r.map((c) => `"${c.replaceAll('"', '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `panel-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  return (
    <div>
      <PageHeader
        title={t("logs.title")}
        subtitle={t("logs.subtitle")}
        action={
          <Button variant="ghost" onClick={exportCsv} disabled={!logs?.length}>
            <Download size={14} className="mr-1 inline" /> {t("logs.export")}
          </Button>
        }
      />

      <div className="mb-5">
        <Select value={eventType} onChange={(e) => { setEventType(e.target.value); setPage(0); }} className="sm:!w-56">
          <option value="">{t("logs.allEvents")}</option>
          <option value="connected">{t("logs.connected")}</option>
          <option value="disconnected">{t("logs.disconnected")}</option>
          <option value="content_changed">{t("logs.contentChanged")}</option>
          <option value="error">{t("logs.error")}</option>
        </Select>
      </div>

      {isLoading ? (
        <Spinner />
      ) : logs?.length === 0 ? (
        <Card><Empty icon={<ScrollText size={40} />} text={t("logs.empty")} /></Card>
      ) : (
        <>
          {/* mobile: card list */}
          <div className="space-y-2 md:hidden">
            {logs?.map((l) => (
              <Card key={l.id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge tone={EVENT_TONE[l.event_type]}>{l.event_type}</Badge>
                  <span className="text-xs text-slate-500">{fmtDate(l.created_at)}</span>
                </div>
                <p className="mt-2 text-sm font-medium text-slate-200">{l.panel_name ?? "—"}</p>
                {l.message && <p className="mt-0.5 break-words text-xs text-slate-400">{l.message}</p>}
              </Card>
            ))}
          </div>

          {/* desktop: table */}
          <Card className="hidden !p-0 overflow-hidden md:block">
            <TableWrap minWidth={680}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/5 text-left text-xs uppercase tracking-wider text-slate-500">
                    <th className="px-5 py-3.5">{t("logs.colTime")}</th>
                    <th className="px-5 py-3.5">{t("logs.colPanel")}</th>
                    <th className="px-5 py-3.5">{t("logs.colEvent")}</th>
                    <th className="px-5 py-3.5">{t("logs.colMessage")}</th>
                  </tr>
                </thead>
                <tbody>
                  {logs?.map((l) => (
                    <tr key={l.id} className="border-b border-white/5 hover:bg-white/[0.03]">
                      <td className="px-5 py-3 text-slate-400">{fmtDate(l.created_at)}</td>
                      <td className="px-5 py-3 font-medium text-slate-200">{l.panel_name ?? "—"}</td>
                      <td className="px-5 py-3"><Badge tone={EVENT_TONE[l.event_type]}>{l.event_type}</Badge></td>
                      <td className="px-5 py-3 text-slate-400">{l.message ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </Card>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>{t("common.prev")}</Button>
            <Button variant="ghost" disabled={(logs?.length ?? 0) < PAGE_SIZE} onClick={() => setPage((p) => p + 1)}>{t("common.next")}</Button>
          </div>
        </>
      )}
    </div>
  );
}
