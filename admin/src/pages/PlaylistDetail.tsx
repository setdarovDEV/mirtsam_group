import { useTranslation } from "react-i18next";
import { closestCenter, DndContext, DragEndEvent, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Film, GripVertical, Image as ImageIcon, Play, Plus, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, errMsg } from "../api/client";
import type { MediaFile, Playlist, PlaylistItem } from "../api/types";
import { Badge, Button, Card, fmtDuration, Modal, PageHeader, Select, Spinner } from "../components/ui";

function SortableRow({
  item,
  onDelete,
}: {
  item: PlaylistItem;
  onDelete: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const m = item.media_file;
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
      className="flex items-center gap-3 rounded-xl bg-white/[0.03] px-3 py-2.5 hover:bg-white/[0.06]"
    >
      <button {...attributes} {...listeners} className="cursor-grab touch-none text-slate-500 hover:text-slate-300">
        <GripVertical size={16} />
      </button>
      <div className="h-10 w-16 shrink-0 overflow-hidden rounded-lg bg-ink-800 sm:h-12 sm:w-20">
        {m.thumbnail_url || (m.file_type === "image" && m.url) ? (
          <img src={m.thumbnail_url ?? m.url ?? ""} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center text-slate-600"><Film size={16} /></div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-white">{m.name}</p>
        <p className="text-xs text-slate-500">
          {m.file_type === "image" ? `${item.display_duration}s` : fmtDuration(m.duration ?? 0)} · {item.transition_effect}
        </p>
      </div>
      <Badge tone={m.file_type === "video" ? "indigo" : "slate"} className="hidden sm:inline-flex">
        {m.file_type === "video" ? <Film size={11} /> : <ImageIcon size={11} />} {m.file_type}
      </Badge>
      <Button variant="danger" className="!px-2 !py-1.5" onClick={() => onDelete(item.id)}>
        <Trash2 size={12} />
      </Button>
    </div>
  );
}

function Preview({ items, onClose }: { items: PlaylistItem[]; onClose: () => void }) {
  const [idx, setIdx] = useState(0);
  const item = items[idx % items.length];
  useEffect(() => {
    if (!item || item.media_file.file_type === "video") return;
    const t = setTimeout(() => setIdx((i) => i + 1), item.display_duration * 1000);
    return () => clearTimeout(t);
  }, [idx, item]);
  if (!item) return null;
  const m = item.media_file;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90" onClick={onClose}>
      <button className="absolute right-6 top-6 rounded-full bg-white/10 p-2 text-white"><X size={20} /></button>
      <div className="max-h-[85vh] max-w-[90vw]" onClick={(e) => e.stopPropagation()}>
        {m.file_type === "image" ? (
          <img key={item.id} src={m.url ?? ""} className="max-h-[85vh] rounded-xl object-contain animate-[fadeIn_0.5s]" />
        ) : (
          <video key={item.id} src={m.url ?? ""} autoPlay muted className="max-h-[85vh] rounded-xl" onEnded={() => setIdx((i) => i + 1)} />
        )}
        <p className="mt-3 text-center text-sm text-slate-400">
          {idx % items.length + 1}/{items.length} — {m.name}
        </p>
      </div>
    </div>
  );
}

export default function PlaylistDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [addModal, setAddModal] = useState(false);
  const [preview, setPreview] = useState(false);
  const [duration, setDuration] = useState(10);
  const [transition, setTransition] = useState("fade");
  const [localOrder, setLocalOrder] = useState<PlaylistItem[] | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const { data: playlist, isLoading } = useQuery<Playlist>({
    queryKey: ["playlists", id],
    queryFn: async () => (await api.get(`/playlists/${id}`)).data,
  });
  const { data: media } = useQuery<MediaFile[]>({
    queryKey: ["media", {}],
    queryFn: async () => (await api.get("/media/")).data,
    enabled: addModal,
  });

  const items = useMemo(() => localOrder ?? playlist?.items ?? [], [localOrder, playlist]);

  const invalidate = () => {
    setLocalOrder(null);
    qc.invalidateQueries({ queryKey: ["playlists"] });
  };

  const addItem = useMutation({
    mutationFn: (mediaId: string) =>
      api.post(`/playlists/${id}/items`, { media_file_id: mediaId, display_duration: duration, transition_effect: transition }),
    onSuccess: invalidate,
    onError: (e) => alert(errMsg(e)),
  });
  const deleteItem = useMutation({
    mutationFn: (itemId: string) => api.delete(`/playlists/${id}/items/${itemId}`),
    onSuccess: invalidate,
  });
  const reorder = useMutation({
    mutationFn: ({ itemId, afterId }: { itemId: string; afterId: string | null }) =>
      api.put(`/playlists/${id}/items/reorder`, { item_id: itemId, after_item_id: afterId }),
    onSuccess: invalidate,
    onError: (e) => { alert(errMsg(e)); invalidate(); },
  });

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIdx = items.findIndex((i) => i.id === active.id);
    const newIdx = items.findIndex((i) => i.id === over.id);
    const next = arrayMove(items, oldIdx, newIdx);
    setLocalOrder(next); // optimistic
    const pos = next.findIndex((i) => i.id === active.id);
    reorder.mutate({ itemId: String(active.id), afterId: pos === 0 ? null : next[pos - 1].id });
  };

  if (isLoading || !playlist) return <Spinner />;

  return (
    <div>
      <Link to="/playlists" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white">
        <ArrowLeft size={15} /> {t("nav.playlists")}
      </Link>
      <PageHeader
        title={playlist.name}
        subtitle={`${t("pl.itemsSummary", { count: items.length, duration: fmtDuration(playlist.total_duration) })} ${playlist.loop_mode ? `· ${t("pld.loopMode")}` : ""}`}
        action={
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setPreview(true)} disabled={items.length === 0}>
              <Play size={14} className="mr-1 inline" /> {t("pld.preview")}
            </Button>
            <Button onClick={() => setAddModal(true)}>
              <Plus size={15} className="mr-1 inline" /> {t("pld.addItem")}
            </Button>
          </div>
        }
      />

      <Card>
        {items.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-500">{t("pld.emptyList")}</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
              <div className="space-y-2">
                {items.map((it) => (
                  <SortableRow key={it.id} item={it} onDelete={(itemId) => deleteItem.mutate(itemId)} />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </Card>

      <Modal open={addModal} title={t("pld.chooseMedia")} onClose={() => setAddModal(false)} wide>
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">{t("pld.imageDuration")}</p>
            <Select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
              {[5, 10, 15, 20, 30, 60].map((d) => <option key={d} value={d}>{t("pld.seconds", { n: d })}</option>)}
            </Select>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">{t("pld.transition")}</p>
            <Select value={transition} onChange={(e) => setTransition(e.target.value)}>
              <option value="fade">Fade</option>
              <option value="slide">Slide</option>
              <option value="none">None</option>
            </Select>
          </div>
        </div>
        <div className="grid max-h-96 grid-cols-2 gap-3 overflow-y-auto pr-1 sm:grid-cols-3">
          {media?.map((m) => (
            <button
              key={m.id}
              onClick={() => addItem.mutate(m.id)}
              className="group overflow-hidden rounded-xl border border-white/10 text-left transition hover:border-indigo-400/60"
            >
              <div className="aspect-video bg-ink-800">
                {m.thumbnail_url || (m.file_type === "image" && m.url) ? (
                  <img src={m.thumbnail_url ?? m.url ?? ""} className="h-full w-full object-cover" loading="lazy" />
                ) : (
                  <div className="flex h-full items-center justify-center text-slate-600"><Film size={20} /></div>
                )}
              </div>
              <p className="truncate px-2.5 py-2 text-xs font-medium text-slate-200">{m.name}</p>
            </button>
          ))}
          {media?.length === 0 && <p className="col-span-2 py-8 text-center text-sm text-slate-500 sm:col-span-3">{t("pld.noMedia")}</p>}
        </div>
      </Modal>

      {preview && <Preview items={items} onClose={() => setPreview(false)} />}
    </div>
  );
}
