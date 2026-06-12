import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Film, Image as ImageIcon, Search, Trash2, UploadCloud } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { api, errMsg } from "../api/client";
import type { MediaFile } from "../api/types";
import { Badge, Card, Empty, fmtBytes, fmtDate, Input, PageHeader, Select, Spinner } from "../components/ui";

export default function MediaPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const { data: media, isLoading } = useQuery<MediaFile[]>({
    queryKey: ["media", { type, search }],
    queryFn: async () =>
      (await api.get("/media/", { params: { type: type || undefined, search: search || undefined } })).data,
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/media/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["media"] }),
    onError: (e) => alert(errMsg(e)),
  });

  const uploadFiles = useCallback(
    async (files: FileList | File[]) => {
      for (const file of Array.from(files)) {
        setUploading((u) => [...u, file.name]);
        const form = new FormData();
        form.append("file", file);
        try {
          await api.post("/media/upload", form);
          qc.invalidateQueries({ queryKey: ["media"] });
        } catch (e) {
          alert(`${file.name}: ${errMsg(e)}`);
        } finally {
          setUploading((u) => u.filter((n) => n !== file.name));
        }
      }
    },
    [qc]
  );

  return (
    <div>
      <PageHeader title={t("media.title")} subtitle={t("media.subtitle")} />

      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); uploadFiles(e.dataTransfer.files); }}
        onClick={() => fileInput.current?.click()}
        className={`mb-6 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed py-10 transition ${
          dragOver ? "border-indigo-400 bg-indigo-500/10" : "border-white/10 hover:border-indigo-400/40 hover:bg-white/[0.02]"
        }`}
      >
        <UploadCloud size={32} className="text-indigo-300" />
        <p className="text-sm font-semibold text-slate-200">{t("media.dropText")}</p>
        <p className="text-xs text-slate-500">{t("media.formats")}</p>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
          onChange={(e) => e.target.files && uploadFiles(e.target.files)}
        />
        {uploading.length > 0 && (
          <div className="mt-2 text-xs text-indigo-300 animate-pulse">{t("media.uploading", { names: uploading.join(", ") })}</div>
        )}
      </div>

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <div className="relative flex-1 sm:min-w-64">
          <Search size={15} className="absolute left-3.5 top-3 text-slate-500" />
          <Input placeholder={t("common.search")} value={search} onChange={(e) => setSearch(e.target.value)} style={{ paddingLeft: "2.4rem" }} />
        </div>
        <Select value={type} onChange={(e) => setType(e.target.value)} className="sm:!w-44">
          <option value="">{t("media.all")}</option>
          <option value="image">{t("media.images")}</option>
          <option value="video">{t("media.videos")}</option>
        </Select>
      </div>

      {isLoading ? (
        <Spinner />
      ) : media?.length === 0 ? (
        <Card><Empty icon={<ImageIcon size={40} />} text={t("media.empty")} /></Card>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {media?.map((m) => (
            <div key={m.id} className="glass group relative overflow-hidden rounded-2xl">
              <div className="aspect-video bg-ink-800">
                {m.thumbnail_url || (m.file_type === "image" && m.url) ? (
                  <img src={m.thumbnail_url ?? m.url ?? ""} alt={m.name} className="h-full w-full object-cover" loading="lazy" />
                ) : (
                  <div className="flex h-full items-center justify-center text-slate-600">
                    <Film size={28} />
                  </div>
                )}
              </div>
              <div className="p-3">
                <p className="truncate text-sm font-semibold text-white" title={m.name}>{m.name}</p>
                <div className="mt-1.5 flex items-center justify-between">
                  <Badge tone={m.file_type === "video" ? "indigo" : "slate"}>
                    {m.file_type === "video" ? <Film size={11} /> : <ImageIcon size={11} />}
                    {m.file_type}
                  </Badge>
                  <span className="text-xs text-slate-500">{fmtBytes(m.file_size)}</span>
                </div>
                <p className="mt-1 text-[10px] text-slate-600">
                  {m.width && m.height ? `${m.width}×${m.height} · ` : ""}{fmtDate(m.created_at)}
                </p>
              </div>
              <button
                onClick={() => confirm(t("media.deleteConfirm", { name: m.name })) && remove.mutate(m.id)}
                className="absolute right-2 top-2 rounded-lg bg-black/60 p-2 text-rose-300 opacity-0 backdrop-blur transition group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 hover:bg-rose-500/30"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
