import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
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
    { to: "/patients", icon: Users, label: "Patients" },
    { to: "/appointments", icon: Calendar, label: "Rendez-vous" },
    { to: "/payments", icon: CreditCard, label: "Paiements" },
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
  const [collapsed, setCollapsed] = useState(false);

  const items = navItems[user?.role as keyof typeof navItems] ?? navItems.secretary;

  return (
    <div className="flex h-screen bg-muted overflow-hidden">
      {/* Sidebar */}
      <aside
        className={`flex flex-col bg-background border-r border-border transition-all duration-200 ${
          collapsed ? "w-14" : "w-56"
        }`}
      >
        {/* Logo */}
        <div className="flex items-center gap-2 px-3 py-4 border-b border-border">
          {!collapsed && (
            <span className="font-bold text-primary text-lg leading-none">CareDesk</span>
          )}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="ml-auto p-1 rounded hover:bg-muted text-muted-foreground"
            title={collapsed ? "Développer" : "Réduire"}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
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
