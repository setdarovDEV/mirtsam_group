import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Shield, Trash2, Users } from "lucide-react";
import { FormEvent, useState } from "react";
import { api, errMsg } from "../api/client";
import type { Admin } from "../api/types";
import { Badge, Button, Card, Empty, fmtDate, Input, Label, Modal, PageHeader, Select, Spinner, TableWrap } from "../components/ui";
import { useAuth } from "../store/auth";

const ROLE_TONE = { super_admin: "indigo", admin: "green", viewer: "slate" } as const;

export default function AdminsPage() {
  const qc = useQueryClient();
  const me = useAuth((s) => s.me);
  const { t } = useTranslation();
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ email: "", full_name: "", role: "admin", password: "" });
  const [error, setError] = useState("");

  const { data: admins, isLoading } = useQuery<Admin[]>({
    queryKey: ["admins"],
    queryFn: async () => (await api.get("/admins/")).data,
  });

  const create = useMutation({
    mutationFn: () => api.post("/admins/", form),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admins"] }); setModal(false); },
    onError: (e) => setError(errMsg(e)),
  });
  const toggle = useMutation({
    mutationFn: (a: Admin) => api.put(`/admins/${a.id}`, { is_active: !a.is_active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admins"] }),
    onError: (e) => alert(errMsg(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admins/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admins"] }),
    onError: (e) => alert(errMsg(e)),
  });

  if (isLoading) return <Spinner />;

  return (
    <div>
      <PageHeader
        title={t("adm.title")}
        subtitle={t("adm.subtitle")}
        action={
          <Button onClick={() => { setForm({ email: "", full_name: "", role: "admin", password: "" }); setError(""); setModal(true); }}>
            <Plus size={15} className="mr-1 inline" /> {t("adm.add")}
          </Button>
        }
      />

      {admins?.length === 0 ? (
        <Card><Empty icon={<Users size={40} />} text={t("adm.empty")} /></Card>
      ) : (
        <>
          {/* mobile: card list */}
          <div className="space-y-3 md:hidden">
            {admins?.map((a) => (
              <Card key={a.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-white">{a.full_name} {a.id === me?.id && <span className="text-xs text-indigo-300">{t("adm.you")}</span>}</p>
                    <p className="truncate text-xs text-slate-500">{a.email}</p>
                  </div>
                  <Badge tone={a.is_active ? "green" : "red"}>{a.is_active ? t("common.active") : t("adm.blocked")}</Badge>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <Badge tone={ROLE_TONE[a.role]}><Shield size={11} /> {a.role}</Badge>
                  <span>{fmtDate(a.last_login)}</span>
                </div>
                {a.id !== me?.id && (
                  <div className="mt-3 flex gap-2 border-t border-white/5 pt-3">
                    <Button variant="ghost" className="flex-1 !px-3 !py-1.5 text-xs" onClick={() => toggle.mutate(a)}>
                      {a.is_active ? t("adm.block") : t("adm.activate")}
                    </Button>
                    <Button variant="danger" className="!px-3 !py-1.5" onClick={() => confirm(t("adm.deleteConfirm", { email: a.email })) && remove.mutate(a.id)}>
                      <Trash2 size={13} />
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>

          {/* desktop: table */}
          <Card className="hidden !p-0 overflow-hidden md:block">
            <TableWrap minWidth={720}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/5 text-left text-xs uppercase tracking-wider text-slate-500">
                    <th className="px-5 py-3.5">{t("adm.colUser")}</th>
                    <th className="px-5 py-3.5">{t("adm.colRole")}</th>
                    <th className="px-5 py-3.5">{t("adm.colStatus")}</th>
                    <th className="px-5 py-3.5">{t("adm.colLastLogin")}</th>
                    <th className="px-5 py-3.5"></th>
                  </tr>
                </thead>
                <tbody>
                  {admins?.map((a) => (
                    <tr key={a.id} className="border-b border-white/5 hover:bg-white/[0.03]">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-white">{a.full_name} {a.id === me?.id && <span className="text-xs text-indigo-300">{t("adm.you")}</span>}</p>
                        <p className="text-xs text-slate-500">{a.email}</p>
                      </td>
                      <td className="px-5 py-3.5">
                        <Badge tone={ROLE_TONE[a.role]}><Shield size={11} /> {a.role}</Badge>
                      </td>
                      <td className="px-5 py-3.5">
                        <Badge tone={a.is_active ? "green" : "red"}>{a.is_active ? t("common.active") : t("adm.blocked")}</Badge>
                      </td>
                      <td className="px-5 py-3.5 text-slate-400">{fmtDate(a.last_login)}</td>
                      <td className="px-5 py-3.5">
                        {a.id !== me?.id && (
                          <div className="flex justify-end gap-2">
                            <Button variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={() => toggle.mutate(a)}>
                              {a.is_active ? t("adm.block") : t("adm.activate")}
                            </Button>
                            <Button variant="danger" className="!px-2.5 !py-1.5" onClick={() => confirm(t("adm.deleteConfirm", { email: a.email })) && remove.mutate(a.id)}>
                              <Trash2 size={13} />
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </Card>
        </>
      )}

      <Modal open={modal} title={t("adm.newTitle")} onClose={() => setModal(false)}>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); create.mutate(); }} className="space-y-4">
          <div><Label>{t("adm.fullName")} *</Label><Input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
          <div><Label>{t("login.email")} *</Label><Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          <div>
            <Label>{t("adm.role")}</Label>
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="viewer">{t("adm.roleViewer")}</option>
              <option value="admin">{t("adm.roleAdmin")}</option>
              <option value="super_admin">{t("adm.roleSuper")}</option>
            </Select>
          </div>
          <div><Label>{t("adm.passwordLabel")} *</Label><Input type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div>
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <Button type="submit" disabled={create.isPending} className="w-full">{t("common.create")}</Button>
        </form>
      </Modal>
    </div>
  );
}
