import {
  Clapperboard,
  Image,
  LayoutDashboard,
  ListVideo,
  LogOut,
  MapPin,
  Menu,
  MonitorSmartphone,
  ScrollText,
  Settings,
  Users,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAdminSocket } from "../lib/ws";
import { useAuth } from "../store/auth";
import LanguageSwitcher from "./LanguageSwitcher";

const NAV = [
  { to: "/dashboard", key: "nav.dashboard", icon: LayoutDashboard },
  { to: "/locations", key: "nav.locations", icon: MapPin },
  { to: "/panels", key: "nav.panels", icon: MonitorSmartphone },
  { to: "/media", key: "nav.media", icon: Image },
  { to: "/playlists", key: "nav.playlists", icon: ListVideo },
  { to: "/admins", key: "nav.admins", icon: Users, superOnly: true },
  { to: "/logs", key: "nav.logs", icon: ScrollText },
  { to: "/settings", key: "nav.settings", icon: Settings },
];

function Brand() {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-400 glow">
        <Clapperboard size={20} className="text-white" />
      </div>
      <div>
        <p className="text-sm font-extrabold tracking-tight text-white">SIGNAGE</p>
        <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">{t("nav.controlCenter")}</p>
      </div>
    </div>
  );
}

export default function Layout() {
  const { me, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  useAdminSocket();

  // close the drawer whenever the route changes (mobile navigation)
  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  // lock body scroll while the drawer is open
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <div className="flex min-h-screen">
      {/* mobile top bar */}
      <header className="fixed inset-x-0 top-0 z-40 flex h-16 items-center justify-between border-b border-white/5 bg-ink-900/80 px-4 backdrop-blur-xl lg:hidden">
        <Brand />
        <button
          onClick={() => setOpen(true)}
          aria-label={t("nav.openMenu")}
          className="rounded-xl p-2.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
        >
          <Menu size={22} />
        </button>
      </header>

      {/* backdrop for the mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden" onClick={() => setOpen(false)} />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-white/5 bg-ink-900/95 backdrop-blur-xl transition-transform duration-300 lg:w-64 lg:translate-x-0 lg:bg-ink-900/70 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between px-6 py-6">
          <Brand />
          <button
            onClick={() => setOpen(false)}
            aria-label={t("nav.closeMenu")}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3">
          {NAV.filter((n) => !n.superOnly || me?.role === "super_admin").map(({ to, key, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                  isActive
                    ? "bg-gradient-to-r from-indigo-500/20 to-transparent text-white border-l-2 border-indigo-400"
                    : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
                }`
              }
            >
              <Icon size={17} />
              {t(key)}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-white/5 p-4">
          <LanguageSwitcher className="mb-3" />
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-sm font-bold text-indigo-300">
              {me?.full_name?.[0]?.toUpperCase() ?? "?"}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-200">{me?.full_name}</p>
              <p className="truncate text-xs text-slate-500">{me?.role}</p>
            </div>
          </div>
          <button
            onClick={() => {
              logout();
              navigate("/login");
            }}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-slate-400 hover:bg-rose-500/10 hover:text-rose-300 transition"
          >
            <LogOut size={15} /> {t("nav.logout")}
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 p-4 pt-20 sm:p-6 sm:pt-22 lg:ml-64 lg:p-8 lg:pt-8">
        <Outlet />
      </main>
    </div>
  );
}
