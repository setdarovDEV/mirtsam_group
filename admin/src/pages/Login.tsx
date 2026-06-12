import { useTranslation } from "react-i18next";
import { Clapperboard, Lock, Mail } from "lucide-react";
import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, errMsg } from "../api/client";
import LanguageSwitcher from "../components/LanguageSwitcher";
import { Button, Input, Label } from "../components/ui";
import { useAuth } from "../store/auth";

export default function LoginPage() {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { setTokens, setMe } = useAuth();
  const navigate = useNavigate();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const { data } = await api.post("/auth/login", { email, password });
      setTokens(data.access_token, data.refresh_token);
      const me = await api.get("/auth/me");
      setMe(me.data);
      navigate("/dashboard");
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center p-4 pt-16 sm:pt-4">
      <LanguageSwitcher className="fixed right-4 top-4 w-36 sm:right-6 sm:top-6" />
      <div className="glass w-full max-w-sm rounded-3xl p-6 sm:p-8">
        <div className="mb-8 flex flex-col items-center gap-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-cyan-400 glow">
            <Clapperboard size={26} className="text-white" />
          </div>
          <div className="text-center">
            <h1 className="text-xl font-extrabold tracking-tight text-white">Digital Signage</h1>
            <p className="text-xs uppercase tracking-[0.25em] text-slate-500">Control Center</p>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <Label>{t("login.email")}</Label>
            <div className="relative">
              <Mail size={15} className="absolute left-3.5 top-3 text-slate-500" />
              <Input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@signage.uz"
                style={{ paddingLeft: "2.4rem" }}
              />
            </div>
          </div>
          <div>
            <Label>{t("login.password")}</Label>
            <div className="relative">
              <Lock size={15} className="absolute left-3.5 top-3 text-slate-500" />
              <Input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                style={{ paddingLeft: "2.4rem" }}
              />
            </div>
          </div>
          {error && <p className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">{error}</p>}
          <Button type="submit" disabled={loading} className="w-full py-3">
            {loading ? t("login.signingIn") : t("login.signIn")}
          </Button>
        </form>
      </div>
    </div>
  );
}
