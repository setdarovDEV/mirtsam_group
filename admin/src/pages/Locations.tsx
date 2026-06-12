import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { api, errMsg } from "../api/client";
import type { Location, PanelMapItem } from "../api/types";
import { Badge, Button, Card, Empty, Input, Label, Modal, PageHeader, Spinner } from "../components/ui";
import MapPicker from "../components/MapPicker";
import DeviceMap from "../components/DeviceMap";

const EMPTY = { name: "", address: "", city: "", latitude: "", longitude: "", description: "" };

export default function LocationsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<Location | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");

  const { data: locations, isLoading } = useQuery<Location[]>({
    queryKey: ["locations"],
    queryFn: async () => (await api.get("/locations/")).data,
  });

  const { data: devices } = useQuery<PanelMapItem[]>({
    queryKey: ["panels-map"],
    queryFn: async () => (await api.get("/panels/map")).data,
    refetchInterval: 15000,
  });

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        ...form,
        latitude: form.latitude ? Number(form.latitude) : null,
        longitude: form.longitude ? Number(form.longitude) : null,
      };
      return editing ? api.put(`/locations/${editing.id}`, body) : api.post("/locations/", body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["locations"] });
      setModal(false);
    },
    onError: (e) => setError(errMsg(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/locations/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["locations"] }),
    onError: (e) => alert(errMsg(e)),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY);
    setError("");
    setModal(true);
  };
  const openEdit = (loc: Location) => {
    setEditing(loc);
    setForm({
      name: loc.name,
      address: loc.address ?? "",
      city: loc.city ?? "",
      latitude: loc.latitude?.toString() ?? "",
      longitude: loc.longitude?.toString() ?? "",
      description: loc.description ?? "",
    });
    setError("");
    setModal(true);
  };

  if (isLoading) return <Spinner />;

  return (
    <div>
      <PageHeader
        title={t("loc.title")}
        subtitle={t("loc.subtitle")}
        action={
          <Button onClick={openCreate}>
            <Plus size={15} className="mr-1 inline" /> {t("loc.add")}
          </Button>
        }
      />

      <Card className="mb-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">{t("loc.deviceMap")}</h3>
            <p className="mt-0.5 text-xs text-slate-500">{t("loc.deviceMapHint")}</p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> {t("loc.online")}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> {t("loc.offline")}
            </span>
          </div>
        </div>
        {devices?.length ? (
          <DeviceMap devices={devices} />
        ) : (
          <p className="rounded-xl bg-white/[0.03] px-4 py-10 text-center text-xs text-slate-500">
            {t("loc.noDevices")}
          </p>
        )}
      </Card>

      {locations?.length === 0 ? (
        <Card><Empty icon={<MapPin size={40} />} text={t("loc.empty")} /></Card>
      ) : (
        <div className="grid gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
          {locations?.map((loc) => (
            <Card key={loc.id} className="group relative">
              <Link to={`/locations/${loc.id}`} className="block">
                <div className="mb-3 flex items-start justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15">
                    <MapPin size={18} className="text-cyan-300" />
                  </div>
                  <Badge tone={loc.online_count > 0 ? "green" : "slate"}>
                    {t("loc.panelsOnline", { online: loc.online_count, total: loc.panels_count })}
                  </Badge>
                </div>
                <h3 className="font-bold text-white">{loc.name}</h3>
                <p className="mt-1 text-xs text-slate-400">{loc.city ?? ""} {loc.address ? `· ${loc.address}` : ""}</p>
              </Link>
              <div className="mt-4 flex gap-2 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100">
                <Button variant="ghost" className="!px-2.5 !py-1.5" onClick={() => openEdit(loc)}>
                  <Pencil size={13} />
                </Button>
                <Button
                  variant="danger"
                  className="!px-2.5 !py-1.5"
                  onClick={() => confirm(t("loc.deleteConfirm", { name: loc.name })) && remove.mutate(loc.id)}
                >
                  <Trash2 size={13} />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modal} title={editing ? t("loc.editTitle") : t("loc.newTitle")} onClose={() => setModal(false)}>
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            save.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <Label>{t("common.name")} *</Label>
            <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t("loc.namePlaceholder")} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>{t("loc.city")}</Label>
              <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Toshkent" />
            </div>
            <div>
              <Label>{t("loc.address")}</Label>
              <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </div>
          </div>
          <div>
            <Label>{t("loc.map")}</Label>
            <MapPicker
              lat={form.latitude ? Number(form.latitude) : null}
              lng={form.longitude ? Number(form.longitude) : null}
              onChange={(lat, lng) => setForm({ ...form, latitude: lat.toFixed(6), longitude: lng.toFixed(6) })}
            />
            {form.latitude && form.longitude && (
              <p className="mt-1.5 text-xs text-slate-500">
                {Number(form.latitude).toFixed(5)}, {Number(form.longitude).toFixed(5)}
                <button type="button" className="ml-2 text-rose-400 hover:text-rose-300" onClick={() => setForm({ ...form, latitude: "", longitude: "" })}>✕</button>
              </p>
            )}
          </div>
          <div>
            <Label>{t("common.description")}</Label>
            <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <Button type="submit" disabled={save.isPending} className="w-full">
            {save.isPending ? t("common.saving") : t("common.save")}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
