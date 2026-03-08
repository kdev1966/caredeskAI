import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useAuth } from "@/contexts/AuthContext";
import { Pagination } from "@/components/ui/Pagination";
import type { PaginatedResponse } from "@/types/patient";

interface AuditLog {
  id: number;
  user_id: number | null;
  user_name: string | null;
  action: string;
  table_name: string;
  record_id: number | null;
  details: string | null;
  created_at: string;
}

interface AuditFilters {
  user_id?: number | null;
  action?: string | null;
  table_name?: string | null;
  date_from?: string | null;
  date_to?: string | null;
  page?: number;
  per_page?: number;
}

const PER_PAGE = 25;

const ACTION_LABELS: Record<string, string> = {
  login: "Connexion",
  logout: "Déconnexion",
  create: "Création",
  update: "Modification",
  delete: "Suppression",
  restore: "Restauration",
  backup: "Sauvegarde",
  import: "Import",
  export: "Export",
};

const TABLE_LABELS: Record<string, string> = {
  patient: "Patient",
  appointment: "RDV",
  consultation: "Consultation",
  payment: "Paiement",
  document: "Document",
  user: "Utilisateur",
  system: "Système",
};

export default function AuditPage() {
  const { token } = useAuth();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<Omit<AuditFilters, "page" | "per_page">>({
    action: null,
    table_name: null,
    date_from: null,
    date_to: null,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke<PaginatedResponse<AuditLog>>("get_audit_logs", {
        token,
        filters: {
          ...filters,
          page,
          per_page: PER_PAGE,
        } as AuditFilters,
      });
      setLogs(result.data);
      setTotal(result.total);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [filters, page, token]);

  useEffect(() => {
    load();
  }, [load]);

  const resetPage = () => setPage(1);

  const formatDateTime = (dt: string) => {
    const d = new Date(dt.replace(" ", "T"));
    return d.toLocaleString("fr-TN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div className="p-6">
      <h1 className="text-xl font-bold mb-5">Journal d'audit</h1>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-4">
        <select
          value={filters.action ?? ""}
          onChange={(e) => {
            setFilters((f) => ({ ...f, action: e.target.value || null }));
            resetPage();
          }}
          className="border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
        >
          <option value="">Toutes les actions</option>
          {Object.entries(ACTION_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>

        <select
          value={filters.table_name ?? ""}
          onChange={(e) => {
            setFilters((f) => ({ ...f, table_name: e.target.value || null }));
            resetPage();
          }}
          className="border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
        >
          <option value="">Toutes les tables</option>
          {Object.entries(TABLE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>

        <input
          type="date"
          value={filters.date_from ?? ""}
          onChange={(e) => {
            setFilters((f) => ({ ...f, date_from: e.target.value || null }));
            resetPage();
          }}
          className="border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
          placeholder="Du"
        />

        <input
          type="date"
          value={filters.date_to ?? ""}
          onChange={(e) => {
            setFilters((f) => ({ ...f, date_to: e.target.value || null }));
            resetPage();
          }}
          className="border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
          placeholder="Au"
        />

        <button
          onClick={() => {
            setFilters({ action: null, table_name: null, date_from: null, date_to: null });
            setPage(1);
          }}
          className="px-3 py-1.5 text-sm text-muted-foreground border border-border rounded-md hover:bg-muted"
        >
          Réinitialiser
        </button>
      </div>

      {/* Table */}
      <div className="bg-background border border-border rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/50 text-muted-foreground text-xs border-b border-border">
                <th className="text-left px-4 py-2.5">Date / Heure</th>
                <th className="text-left px-4 py-2.5">Utilisateur</th>
                <th className="text-left px-4 py-2.5">Action</th>
                <th className="text-left px-4 py-2.5">Entité</th>
                <th className="text-left px-4 py-2.5">Enreg.</th>
                <th className="text-left px-4 py-2.5">Détails</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-muted-foreground">
                    Chargement...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-muted-foreground">
                    Aucun événement.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr
                    key={log.id}
                    className="border-b border-border last:border-0 hover:bg-muted/30"
                  >
                    <td className="px-4 py-2 font-mono text-xs text-muted-foreground">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="px-4 py-2">
                      {log.user_name ?? "—"}
                    </td>
                    <td className="px-4 py-2">
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-medium ${actionBadgeClass(log.action)}`}
                      >
                        {ACTION_LABELS[log.action] ?? log.action}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-muted-foreground">
                      {TABLE_LABELS[log.table_name] ?? log.table_name}
                    </td>
                    <td className="px-4 py-2 text-muted-foreground">
                      {log.record_id ?? "—"}
                    </td>
                    <td className="px-4 py-2 text-muted-foreground truncate max-w-xs text-xs">
                      {log.details ?? "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} perPage={PER_PAGE} total={total} onPageChange={setPage} />
      </div>
    </div>
  );
}

function actionBadgeClass(action: string): string {
  switch (action) {
    case "login":
    case "logout":
      return "bg-blue-100 text-blue-700";
    case "create":
      return "bg-green-100 text-green-700";
    case "update":
      return "bg-yellow-100 text-yellow-700";
    case "delete":
      return "bg-red-100 text-red-700";
    case "restore":
    case "backup":
      return "bg-purple-100 text-purple-700";
    default:
      return "bg-muted text-muted-foreground";
  }
}
