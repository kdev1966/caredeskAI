import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNetwork } from "@/contexts/NetworkContext";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatTime, formatTND, toISODate } from "@/lib/format";
import type { Appointment, AppointmentFilters } from "@/types/appointment";
import type { PaginatedResponse } from "@/types/patient";
import type { ServerStatus } from "@/types/network";
import { Calendar, Users, Clock, Plus, Banknote, Stethoscope, Wifi, WifiOff } from "lucide-react";
import { useNavigate } from "react-router-dom";

interface DayStats {
  totalToday: number;
  pending: number;
  totalPatients: number;
}

interface FinancialStats {
  collected_today: number;
  collected_month: number;
  consultations_month: number;
}

export default function SecretaryDashboard() {
  const navigate = useNavigate();
  const { isServerMode } = useNetwork();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [stats, setStats] = useState<DayStats>({ totalToday: 0, pending: 0, totalPatients: 0 });
  const [financial, setFinancial] = useState<FinancialStats>({
    collected_today: 0,
    collected_month: 0,
    consultations_month: 0,
  });
  const [loading, setLoading] = useState(true);
  const [sessionCount, setSessionCount] = useState(0);
  const [serverStatus, setServerStatus] = useState<ServerStatus>({ running: false, address: null });
  const today = toISODate(new Date());
  const month = today.slice(0, 7);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [aptsResponse, patientsResponse, finStats] = await Promise.all([
        invoke<PaginatedResponse<Appointment>>("list_appointments", {
          filters: { date: today, per_page: 200 } as AppointmentFilters,
        }),
        invoke<PaginatedResponse<unknown>>("list_patients", {
          page: 1,
          perPage: 1,
          includeDeleted: false,
        }),
        invoke<FinancialStats>("get_secretary_stats", { date: today, month }),
      ]);

      const apts = aptsResponse.data;
      setAppointments(apts);
      setStats({
        totalToday: apts.length,
        pending: apts.filter((a) => a.status === "pending").length,
        totalPatients: (patientsResponse as { total: number }).total,
      });
      setFinancial(finStats);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [today, month]);

  const loadServerInfo = useCallback(async () => {
    if (!isServerMode) return;
    try {
      const [count, status] = await Promise.all([
        invoke<number>("get_active_sessions_count"),
        invoke<ServerStatus>("get_lan_server_status"),
      ]);
      setSessionCount(count);
      setServerStatus(status);
    } catch (err) {
      console.error(err);
    }
  }, [isServerMode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    loadServerInfo();
    if (!isServerMode) return;
    const id = setInterval(loadServerInfo, 30_000);
    return () => clearInterval(id);
  }, [isServerMode, loadServerInfo]);

  return (
    <div className="p-6 max-w-5xl mx-auto">
      {/* Page header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Tableau de bord</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {new Date().toLocaleDateString("fr-TN", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => navigate("/patients")}
            className="flex items-center gap-1.5 px-3 py-2 text-sm bg-background border border-border rounded-md hover:bg-muted"
          >
            <Plus className="w-4 h-4" />
            Nouveau Patient
          </button>
          <button
            onClick={() => navigate("/appointments")}
            className="flex items-center gap-1.5 px-3 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
          >
            <Plus className="w-4 h-4" />
            Nouveau RDV
          </button>
        </div>
      </div>

      {/* Server mode: LAN status banner */}
      {isServerMode && (
        <div className={`flex items-center gap-3 px-4 py-2.5 mb-4 rounded-lg border text-sm ${
          serverStatus.running
            ? "bg-green-50 border-green-200 text-green-800"
            : "bg-amber-50 border-amber-200 text-amber-800"
        }`}>
          {serverStatus.running
            ? <Wifi className="w-4 h-4 shrink-0 text-green-600" />
            : <WifiOff className="w-4 h-4 shrink-0 text-amber-600" />
          }
          <span className="flex-1">
            {serverStatus.running ? (
              <>
                Serveur LAN actif —{" "}
                <strong className="font-mono">{serverStatus.address}</strong>
                {" · "}
                <strong>{sessionCount}</strong>{" "}
                {sessionCount <= 1 ? "poste connecté" : "postes connectés"}
                {sessionCount > 1 && <span className="opacity-70 ml-1">(dont le médecin)</span>}
              </>
            ) : (
              "Serveur LAN en cours de démarrage…"
            )}
          </span>
        </div>
      )}

      {/* Row 1 — Activité du jour */}
      <div className="grid grid-cols-3 gap-4 mb-3">
        <StatCard
          icon={<Calendar className="w-5 h-5 text-primary" />}
          label="RDV aujourd'hui"
          value={stats.totalToday}
          loading={loading}
        />
        <StatCard
          icon={<Clock className="w-5 h-5 text-yellow-600" />}
          label="En attente"
          value={stats.pending}
          loading={loading}
        />
        <StatCard
          icon={<Users className="w-5 h-5 text-green-600" />}
          label="Patients enregistrés"
          value={stats.totalPatients}
          loading={loading}
        />
      </div>

      {/* Row 2 — Finances du mois */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        <StatCardMoney
          icon={<Banknote className="w-5 h-5 text-green-600" />}
          label="Encaissé aujourd'hui"
          value={financial.collected_today}
          loading={loading}
          color="text-green-600"
        />
        <StatCardMoney
          icon={<Banknote className="w-5 h-5 text-blue-600" />}
          label="Encaissé ce mois"
          value={financial.collected_month}
          loading={loading}
          color="text-blue-600"
        />
        <StatCard
          icon={<Stethoscope className="w-5 h-5 text-violet-600" />}
          label="Consultations ce mois"
          value={financial.consultations_month}
          loading={loading}
        />
      </div>

      {/* Today's appointments */}
      <div className="bg-background border border-border rounded-lg">
        <div className="px-4 py-3 border-b border-border">
          <h2 className="font-semibold">Rendez-vous du jour</h2>
        </div>
        {loading ? (
          <div className="p-8 text-center text-muted-foreground text-sm">Chargement...</div>
        ) : appointments.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground text-sm">
            Aucun rendez-vous aujourd'hui.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted-foreground text-xs border-b border-border">
                <th className="text-left px-4 py-2">Heure</th>
                <th className="text-left px-4 py-2">Patient</th>
                <th className="text-left px-4 py-2">Type</th>
                <th className="text-left px-4 py-2">Statut</th>
                <th className="text-left px-4 py-2">Honoraires</th>
              </tr>
            </thead>
            <tbody>
              {appointments.map((apt) => {
                const noShow = apt.status === "no_show" || apt.status === "cancelled";
                return (
                  <tr
                    key={apt.id}
                    className={`border-b border-border last:border-0 ${noShow ? "opacity-60" : "hover:bg-muted/50"}`}
                  >
                    <td className="px-4 py-2.5 font-medium">
                      {formatTime(apt.start_time)} – {formatTime(apt.end_time)}
                    </td>
                    <td className="px-4 py-2.5">
                      {apt.patient_name ?? <span className="text-muted-foreground">#{apt.patient_id}</span>}
                    </td>
                    <td className="px-4 py-2.5 capitalize">{apt.type.replace("_", " ")}</td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={apt.status} />
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {noShow ? "—" : `${apt.fee.toFixed(3)} TND`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  loading,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  loading: boolean;
}) {
  return (
    <div className="bg-background border border-border rounded-lg p-4">
      <div className="flex items-center justify-between mb-2">{icon}</div>
      <div className={`text-2xl font-bold ${loading ? "text-muted-foreground" : ""}`}>
        {loading ? "..." : value}
      </div>
      <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
    </div>
  );
}

function StatCardMoney({
  icon,
  label,
  value,
  loading,
  color,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  loading: boolean;
  color: string;
}) {
  return (
    <div className="bg-background border border-border rounded-lg p-4">
      <div className="flex items-center justify-between mb-2">{icon}</div>
      <div className={`text-xl font-bold ${loading ? "text-muted-foreground" : color}`}>
        {loading ? "..." : formatTND(value)}
      </div>
      <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
    </div>
  );
}
