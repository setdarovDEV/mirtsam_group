import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "@tanstack/react-query";
import { KeyRound, ShieldCheck, User } from "lucide-react";
import { FormEvent, useState } from "react";
import { api, errMsg } from "../api/client";
import { Badge, Button, Card, fmtDate, Input, Label, PageHeader } from "../components/ui";
import { useAuth } from "../store/auth";

export default function SettingsPage() {
  const me = useAuth((s) => s.me);
  const { t } = useTranslation();
  const [kioskPassword, setKioskPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const { data: sysSettings } = useQuery({
    queryKey: ["settings"],
    queryFn: async () => (await api.get("/settings/")).data,
  });

  const saveKiosk = useMutation({
    mutationFn: () => api.put("/settings/kiosk-password", { password: kioskPassword }),
    onSuccess: () => { setMsg(t("set.saved")); setError(""); setKioskPassword(""); },
    onError: (e) => { setError(errMsg(e)); setMsg(""); },
  });

  return (
    <div>
      <PageHeader title={t("set.title")} subtitle={t("set.subtitle")} />

      <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
        <Card>
          <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-white">
            <User size={16} className="text-indigo-300" /> {t("set.profile")}
          </h3>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between gap-3"><span className="shrink-0 text-slate-400">{t("set.name")}</span><span className="min-w-0 truncate text-right text-slate-200">{me?.full_name}</span></div>
            <div className="flex justify-between gap-3"><span className="shrink-0 text-slate-400">Email</span><span className="min-w-0 break-all text-right text-slate-200">{me?.email}</span></div>
            <div className="flex justify-between gap-3"><span className="shrink-0 text-slate-400">{t("set.role")}</span><Badge tone="indigo"><ShieldCheck size={11} /> {me?.role}</Badge></div>
            <div className="flex justify-between gap-3"><span className="shrink-0 text-slate-400">{t("set.lastLogin")}</span><span className="text-right text-slate-200">{fmtDate(me?.last_login ?? null)}</span></div>
          </div>
        </Card>

        {me?.role === "super_admin" && (
          <Card>
            <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-white">
              <KeyRound size={16} className="text-amber-300" /> {t("set.kioskTitle")}
            </h3>
            <p className="mb-4 text-xs text-slate-400">
              {t("set.kioskDesc")}
              {sysSettings?.kiosk_password_set === false && " " + t("set.kioskMaster")}
            </p>
            <form
              onSubmit={(e: FormEvent) => { e.preventDefault(); saveKiosk.mutate(); }}
              className="space-y-3"
            >
              <div>
                <Label>{t("set.newPassword")}</Label>
                <Input
                  type="password" required minLength={4} maxLength={32}
                  value={kioskPassword} onChange={(e) => setKioskPassword(e.target.value)}
                />
              </div>
              {msg && <p className="text-xs text-emerald-300">{msg}</p>}
              {error && <p className="text-xs text-rose-300">{error}</p>}
              <Button type="submit" disabled={saveKiosk.isPending}>{t("common.save")}</Button>
            </form>
          </Card>
        )}
      </div>
    </div>
  );
}
