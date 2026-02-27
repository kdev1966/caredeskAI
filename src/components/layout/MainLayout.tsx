import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useNetwork } from "@/contexts/NetworkContext";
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
  FileText,
  Wifi,
  Monitor,
} from "lucide-react";

const navItems = {
  secretary: [
    { to: "/dashboard", icon: Home, label: "Tableau de bord" },
    { to: "/patients", icon: Users, label: "Patients" },
    { to: "/appointments", icon: Calendar, label: "Rendez-vous" },
    { to: "/payments", icon: CreditCard, label: "Paiements" },
  ],
  doctor: [
    { to: "/dashboard", icon: Home, label: "Tableau de bord" },
    { to: "/today", icon: ClipboardList, label: "Patients du jour" },
    { to: "/consultations", icon: Stethoscope, label: "Consultations" },
    { to: "/documents", icon: FileText, label: "Documents" },
    { to: "/billing", icon: CreditCard, label: "Paiements" },
  ],
  admin: [
    { to: "/dashboard", icon: Home, label: "Tableau de bord" },
    { to: "/audit", icon: ClipboardList, label: "Audit" },
    { to: "/settings", icon: Settings, label: "Paramètres" },
  ],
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

  const items = navItems[user?.role as keyof typeof navItems] ?? navItems.secretary;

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
              <img src="/logo.png" alt="CareDesk" className="w-10 h-10 object-contain" />
            </div>
          ) : (
            <div className="px-2 pt-3 pb-2">
              <img src="/logo.png" alt="CareDesk" className="w-full h-24 object-contain" />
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
          {/* Network status indicator */}
          {(isClientMode || isServerMode) && (
            <div
              className={`flex items-center gap-1.5 px-2 py-1.5 mb-1 rounded-md ${
                isClientMode ? "bg-green-50 text-green-700" : "bg-blue-50 text-blue-700"
              }`}
              title={
                isClientMode
                  ? `Connecté au serveur: ${serverBaseUrl}`
                  : "Ce poste est le serveur LAN"
              }
            >
              {isClientMode ? (
                <Wifi className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Monitor className="w-3.5 h-3.5 shrink-0" />
              )}
              {!collapsed && (
                <span className="text-xs truncate">
                  {isClientMode
                    ? `Serveur: ${serverBaseUrl.replace("http://", "")}`
                    : "Serveur LAN actif"}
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
