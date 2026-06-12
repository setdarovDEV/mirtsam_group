import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, ListVideo, Plus, Trash2 } from "lucide-react";
import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { api, errMsg } from "../api/client";
import type { Playlist } from "../api/types";
import { Badge, Button, Card, Empty, fmtDuration, Input, Label, Modal, PageHeader, Spinner } from "../components/ui";

export default function PlaylistsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ name: "", description: "" });
  const [error, setError] = useState("");

  const { data: playlists, isLoading } = useQuery<Playlist[]>({
    queryKey: ["playlists"],
    queryFn: async () => (await api.get("/playlists/")).data,
  });

  const create = useMutation({
    mutationFn: () => api.post("/playlists/", form),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["playlists"] }); setModal(false); },
    onError: (e) => setError(errMsg(e)),
  });
  const duplicate = useMutation({
    mutationFn: (id: string) => api.post(`/playlists/${id}/duplicate`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["playlists"] }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/playlists/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["playlists"] }),
    onError: (e) => alert(errMsg(e)),
  });

  if (isLoading) return <Spinner />;

  return (
    <div>
      <PageHeader
        title={t("pl.title")}
        subtitle={t("pl.subtitle")}
        action={
          <Button onClick={() => { setForm({ name: "", description: "" }); setError(""); setModal(true); }}>
            <Plus size={15} className="mr-1 inline" /> {t("pl.new")}
          </Button>
        }
      />

      {playlists?.length === 0 ? (
        <Card><Empty icon={<ListVideo size={40} />} text={t("pl.empty")} /></Card>
      ) : (
        <div className="grid gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
          {playlists?.map((pl) => (
            <Card key={pl.id} className="group">
              <Link to={`/playlists/${pl.id}`} className="block">
                <div className="mb-3 flex items-start justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15">
                    <ListVideo size={18} className="text-violet-300" />
                  </div>
                  <Badge tone={pl.is_active ? "green" : "slate"}>{pl.is_active ? t("common.active") : t("common.inactive")}</Badge>
                </div>
                <h3 className="font-bold text-white">{pl.name}</h3>
                <p className="mt-1 text-xs text-slate-400">
                  {t("pl.itemsSummary", { count: pl.items_count, duration: fmtDuration(pl.total_duration) })} {pl.loop_mode ? `· ${t("pl.loop")}` : ""}
                </p>
              </Link>
              <div className="mt-4 flex gap-2 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
                <Button variant="ghost" className="!px-2.5 !py-1.5" onClick={() => duplicate.mutate(pl.id)} title={t("pl.duplicate")}>
                  <Copy size={13} />
                </Button>
                <Button variant="danger" className="!px-2.5 !py-1.5" onClick={() => confirm(t("pl.deleteConfirm", { name: pl.name })) && remove.mutate(pl.id)}>
                  <Trash2 size={13} />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modal} title={t("pl.new")} onClose={() => setModal(false)}>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); create.mutate(); }} className="space-y-4">
          <div><Label>{t("common.name")} *</Label><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t("pl.namePlaceholder")} /></div>
          <div><Label>{t("common.description")}</Label><Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <Button type="submit" disabled={create.isPending} className="w-full">{t("common.create")}</Button>
        </form>
      </Modal>
    </div>
  );
}
