import { useState, useEffect, useCallback } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { useAuth } from "@/contexts/AuthContext";
import { useNetwork } from "@/contexts/NetworkContext";
import { IS_PRO, EDITION_NAME } from "@/lib/edition";
import type { ServerStatus } from "@/types/network";
import {
  Home,
  Users,
  Calendar,
  CreditCard,
  Settings,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Stethoscope,
  ClipboardList,
  Armchair,
  FileText,
  Wifi,
  WifiOff,
  Monitor,
  Pill,
} from "lucide-react";

type NavItem = { to: string; icon: React.ComponentType<{ className?: string }>; label: string };

const navItems: Record<string, NavItem[]> = {
  secretary: [
    { to: "/dashboard", icon: Home, label: "Tableau de bord" },
    { to: "/patients", icon: Users, label: "Patients" },
    { to: "/appointments", icon: Calendar, label: "Rendez-vous" },
    { to: "/waiting-room", icon: Armchair, label: "Salle d'attente" },
    { to: "/payments", icon: CreditCard, label: "Paiements" },
  ],
  admin: [
    { to: "/dashboard", icon: Home, label: "Tableau de bord" },
    { to: "/audit", icon: ClipboardList, label: "Audit" },
    { to: "/settings", icon: Settings, label: "Paramètres" },
  ],
  ...(IS_PRO
    ? {
        doctor: [
          { to: "/dashboard", icon: Home, label: "Tableau de bord" },
          { to: "/today", icon: ClipboardList, label: "Patients du jour" },
          { to: "/consultations", icon: Stethoscope, label: "Consultations" },
          { to: "/documents", icon: FileText, label: "Documents" },
          { to: "/billing", icon: CreditCard, label: "Paiements" },
          { to: "/vidal", icon: Pill, label: "Vidal" },
        ],
      }
    : {}),
};

const roleLabels: Record<string, string> = {
  admin: "Administrateur",
  secretary: "Secrétaire",
  doctor: "Médecin",
};

export function MainLayout() {
  const { user, logout } = useAuth();
  const { isClientMode, isServerMode, serverBaseUrl } = useNetwork();
  const [collapsed, setCollapsed] = useState(false);
  const [sessionCount, setSessionCount] = useState(0);
  const [serverStatus, setServerStatus] = useState<ServerStatus>({ running: false, address: null });

  const loadServerInfo = useCallback(async () => {
    if (!IS_PRO || !isServerMode) return;
    try {
      const [count, status] = await Promise.all([
        invoke<number>("get_active_sessions_count"),
        invoke<ServerStatus>("get_lan_server_status"),
      ]);
      setSessionCount(count);
      setServerStatus(status);
    } catch { /* silencieux */ }
  }, [isServerMode]);

  useEffect(() => {
    if (!isServerMode) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadServerInfo();
    const id = setInterval(loadServerInfo, 30_000);
    return () => clearInterval(id);
  }, [isServerMode, loadServerInfo]);

  const items = navItems[user?.role ?? "secretary"] ?? navItems.secretary;
  const logoSrc = IS_PRO ? "/logo-pro.png" : "/logo-lite.png";

  return (
    <div className="flex h-screen bg-muted overflow-hidden">
      {/* Sidebar */}
      <aside
        className={`flex flex-col bg-background border-r border-border transition-all duration-200 ${
          collapsed ? "w-14" : "w-72"
        }`}
      >
        {/* Logo */}
        <div className="border-b border-border">
          {collapsed ? (
            <div className="flex items-center justify-center py-3">
              <img src={logoSrc} alt={EDITION_NAME} className="w-10 h-10 object-contain" />
            </div>
          ) : (
            <div className="px-3 pt-3 pb-2">
              <img src={logoSrc} alt={EDITION_NAME} className="w-full h-auto" />
            </div>
          )}
          <div className="flex justify-end px-2 pb-1">
            <button
              onClick={() => setCollapsed(!collapsed)}
              className="p-1 rounded hover:bg-muted text-muted-foreground"
              title={collapsed ? "Développer" : "Réduire"}
            >
              {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 py-2 space-y-0.5 px-1.5 overflow-y-auto">
          {items.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm transition-colors ${
                  isActive
                    ? "bg-primary/10 text-primary font-medium"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`
              }
              title={collapsed ? label : undefined}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {!collapsed && <span>{label}</span>}
            </NavLink>
          ))}
        </nav>

        {/* User info */}
        <div className="border-t border-border p-2">
          {/* Network status (Pro only) */}
          {IS_PRO && isServerMode && (
            <div className={`mb-1 rounded-md border px-2 py-1.5 ${
              serverStatus.running
                ? "bg-green-50 border-green-200 text-green-800"
                : "bg-amber-50 border-amber-200 text-amber-700"
            }`}>
              <div className="flex items-center gap-1.5">
                {serverStatus.running
                  ? <Wifi className="w-3.5 h-3.5 shrink-0 text-green-600" />
                  : <WifiOff className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                }
                {!collapsed && (
                  <span className="text-xs font-medium truncate">
                    {serverStatus.running ? "Serveur LAN actif" : "Serveur LAN…"}
                  </span>
                )}
              </div>
              {!collapsed && serverStatus.running && (
                <div className="mt-0.5 pl-5 space-y-0.5">
                  <p className="text-xs font-mono text-green-700 truncate">{serverStatus.address}</p>
                  <p className="text-xs text-green-700">
                    {sessionCount} {sessionCount <= 1 ? "poste connecté" : "postes connectés"}
                    {sessionCount > 1 && <span className="opacity-70"> (dont le médecin)</span>}
                  </p>
                </div>
              )}
            </div>
          )}
          {IS_PRO && isClientMode && (
            <div className="flex items-center gap-1.5 px-2 py-1.5 mb-1 rounded-md bg-blue-50 border border-blue-200 text-blue-700">
              <Monitor className="w-3.5 h-3.5 shrink-0" />
              {!collapsed && (
                <span className="text-xs truncate">
                  {serverBaseUrl.replace("http://", "")}
                </span>
              )}
            </div>
          )}

          {!collapsed && (
            <div className="px-2 py-1 mb-1">
              <p className="text-xs font-medium truncate">{user?.full_name}</p>
              <p className="text-xs text-muted-foreground">
                {roleLabels[user?.role ?? ""] ?? user?.role}
              </p>
            </div>
          )}
          <button
            onClick={logout}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-sm text-muted-foreground hover:bg-red-50 hover:text-destructive transition-colors"
            title={collapsed ? "Déconnexion" : undefined}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Déconnexion</span>}
          </button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 overflow-auto">
        <Outlet />
      </main>
    </div>
  );
}
