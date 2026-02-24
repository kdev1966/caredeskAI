import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatTime, toISODate } from "@/lib/format";
import type { Appointment, AppointmentFilters } from "@/types/appointment";
import type { PaginatedResponse } from "@/types/patient";
import { Calendar, Users, Clock, Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";

interface DayStats {
  totalToday: number;
  pending: number;
  totalPatients: number;
}

export default function SecretaryDashboard() {
  const navigate = useNavigate();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [stats, setStats] = useState<DayStats>({ totalToday: 0, pending: 0, totalPatients: 0 });
  const [loading, setLoading] = useState(true);
  const today = toISODate(new Date());

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      // Fetch today's appointments (for the first doctor found, or all)
      const [aptsResponse, patientsResponse] = await Promise.all([
        invoke<PaginatedResponse<Appointment>>("list_appointments", {
          filters: { date: today, per_page: 200 } as AppointmentFilters,
        }),
        invoke<PaginatedResponse<unknown>>("list_patients", {
          page: 1,
          perPage: 1,
          includeDeleted: false,
        }),
      ]);

      const apts = aptsResponse.data;
      setAppointments(apts);
      setStats({
        totalToday: apts.length,
        pending: apts.filter((a) => a.status === "pending").length,
        totalPatients: (patientsResponse as { total: number }).total,
      });
    } catch {
      // ignore errors silently on dashboard
    } finally {
      setLoading(false);
    }
  }, [today]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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

      {/* Stats cards */}
      <div className="grid grid-cols-3 gap-4 mb-6">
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
              {appointments.map((apt) => (
                <tr key={apt.id} className="border-b border-border last:border-0 hover:bg-muted/50">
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
                  <td className="px-4 py-2.5">{apt.fee.toFixed(3)} TND</td>
                </tr>
              ))}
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
      <div className="flex items-center justify-between mb-2">
        {icon}
      </div>
      <div className={`text-2xl font-bold ${loading ? "text-muted-foreground" : ""}`}>
        {loading ? "..." : value}
      </div>
      <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
    </div>
  );
}
