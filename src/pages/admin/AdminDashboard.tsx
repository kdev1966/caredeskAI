import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Users, HardDrive, ShieldCheck, Settings, Database, Pill } from "lucide-react";
import { formatDateLong, formatDate } from "@/lib/format";
import { IS_PRO } from "@/lib/edition";
import type { User } from "@/types/user";
import type { BackupInfo } from "@/types/backup";

interface AuditLog {
  id: number;
  user_id: number | null;
  action: string;
  table_name: string;
  record_id: number | null;
  details: string | null;
  created_at: string;
}

const ACTION_LABELS: Record<string, string> = {
  login: "Connexion",
  logout: "Déconnexion",
  create: "Création",
  update: "Modification",
  delete: "Suppression",
  restore: "Restauration",
  backup: "Sauvegarde",
};

const TABLE_LABELS: Record<string, string> = {
  user: "Utilisateur",
  patient: "Patient",
  appointment: "Rendez-vous",
  consultation: "Consultation",
  payment: "Paiement",
  document: "Document",
  cabinet_settings: "Paramètres",
};

function formatDateTime(dt: string): string {
  if (!dt) return "—";
  const d = new Date(dt.includes("T") ? dt : dt + "Z");
  return d.toLocaleString("fr-TN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

interface MedicationsInfo {
  count: number;
  imported_at: string | null;
}

interface Stats {
  totalUsers: number;
  activeUsers: number;
  totalPatients: number;
  dbSizeBytes: number;
  lastBackup: BackupInfo | null;
  medications: MedicationsInfo | null;
}

export default function AdminDashboard() {
  const navigate = useNavigate();
  const { token } = useAuth();
  const [stats, setStats] = useState<Stats>({
    totalUsers: 0,
    activeUsers: 0,
    totalPatients: 0,
    dbSizeBytes: 0,
    lastBackup: null,
    medications: null,
  });
  const [recentLogs, setRecentLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const [users, backups, auditRes, patientsRes, dbSize, meds] = await Promise.all([
          invoke<User[]>("list_users"),
          invoke<BackupInfo[]>("list_backups").catch(() => [] as BackupInfo[]),
          invoke<{ data: AuditLog[]; total: number }>("get_audit_logs", {
            token, filters: { per_page: 8, page: 1 },
          }),
          invoke<{ total: number }>("list_patients", {
            page: 1, perPage: 1, includeDeleted: false,
          }),
          invoke<number>("get_db_size").catch(() => 0),
          IS_PRO
            ? invoke<MedicationsInfo>("get_medications_info").catch(() => null)
            : Promise.resolve(null),
        ]);

        if (cancelled) return;

        const sortedBackups = [...backups].sort(
          (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );

        setStats({
          totalUsers: users.length,
          activeUsers: users.filter((u: User) => u.is_active).length,
          totalPatients: patientsRes.total,
          dbSizeBytes: dbSize,
          lastBackup: sortedBackups[0] ?? null,
          medications: meds,
        });
        setRecentLogs(auditRes.data);
      } catch (err) {
        console.error(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [token]);

  return (
    <div className="p-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Tableau de bord</h1>
        <p className="text-muted-foreground text-sm mt-0.5 capitalize">
          {formatDateLong(new Date())}
        </p>
      </div>

      {loading ? (
        <div className="py-16 text-center text-muted-foreground text-sm">Chargement...</div>
      ) : (
        <>
          {/* Stat cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            <StatCard
              icon={<Users className="w-5 h-5 text-blue-500" />}
              label="Utilisateurs actifs"
              value={`${stats.activeUsers} / ${stats.totalUsers}`}
              sub="comptes au total"
            />
            <StatCard
              icon={<Database className="w-5 h-5 text-green-500" />}
              label="Patients enregistrés"
              value={stats.totalPatients}
              sub="dans la base"
            />
            <StatCard
              icon={<HardDrive className="w-5 h-5 text-purple-500" />}
              label="Taille de la base"
              value={formatSize(stats.dbSizeBytes)}
              sub="fichier SQLite"
            />
            <StatCard
              icon={<HardDrive className="w-5 h-5 text-orange-500" />}
              label="Dernier backup"
              value={
                stats.lastBackup
                  ? formatDateTime(stats.lastBackup.created_at).split(" ")[0]
                  : "Aucun"
              }
              sub={
                stats.lastBackup
                  ? formatSize(stats.lastBackup.size_bytes)
                  : "Configurer dans Paramètres"
              }
            />
          </div>

          {/* Medications card — Pro only */}
          {IS_PRO && stats.medications !== null && (
            <div className="mb-8">
              <div
                className="bg-background border border-border rounded-lg p-4 flex items-center justify-between cursor-pointer hover:bg-muted/30 transition-colors"
                onClick={() => navigate("/settings?tab=medications")}
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-md bg-teal-50 flex items-center justify-center">
                    <Pill className="w-5 h-5 text-teal-600" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold">Base médicaments AMM</p>
                    <p className="text-xs text-muted-foreground">
                      {stats.medications.count > 0
                        ? `${stats.medications.count.toLocaleString("fr-TN")} médicaments — mis à jour le ${stats.medications.imported_at ? formatDate(stats.medications.imported_at) : "—"}`
                        : "Base non chargée — configurez dans Paramètres"}
                    </p>
                  </div>
                </div>
                <span className="text-xs text-primary hover:underline">Mettre à jour →</span>
              </div>
            </div>
          )}

          {/* Quick actions */}
          <div className="flex gap-3 mb-8">
            <button
              onClick={() => navigate("/settings")}
              className="flex items-center gap-2 px-4 py-2 rounded-md border border-border text-sm hover:bg-muted transition-colors"
            >
              <Settings className="w-4 h-4" />
              Paramètres cabinet
            </button>
            <button
              onClick={() => navigate("/audit")}
              className="flex items-center gap-2 px-4 py-2 rounded-md border border-border text-sm hover:bg-muted transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              Journal d'audit complet
            </button>
          </div>

          {/* Recent audit logs */}
          <div className="bg-background border border-border rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <h2 className="text-sm font-semibold">Activité récente</h2>
              <button
                onClick={() => navigate("/audit")}
                className="text-xs text-primary hover:underline"
              >
                Voir tout
              </button>
            </div>
            {recentLogs.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground text-sm">
                Aucune activité enregistrée.
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/50">
                    <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">Date</th>
                    <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">Action</th>
                    <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">Table</th>
                    <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">Détails</th>
                  </tr>
                </thead>
                <tbody>
                  {recentLogs.map((log) => (
                    <tr key={log.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                      <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap">
                        {formatDateTime(log.created_at)}
                      </td>
                      <td className="px-4 py-2.5 font-medium">
                        {ACTION_LABELS[log.action] ?? log.action}
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">
                        {TABLE_LABELS[log.table_name] ?? log.table_name}
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground truncate max-w-xs">
                        {log.details ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  sub: string;
}) {
  return (
    <div className="bg-background border border-border rounded-lg p-4 flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{label}</span>
        {icon}
      </div>
      <p className="text-2xl font-bold">{value}</p>
      <p className="text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}
