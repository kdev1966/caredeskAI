import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigate } from "react-router-dom";
import { formatTime, toISODate } from "@/lib/format";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { Appointment } from "@/types/appointment";
import type { PaginatedResponse } from "@/types/patient";
import { Calendar, Users, Stethoscope } from "lucide-react";

interface Stats {
  today: number;
  week: number;
  month: number;
}

export default function DoctorDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [todayAppointments, setTodayAppointments] = useState<Appointment[]>([]);
  const [stats, setStats] = useState<Stats>({ today: 0, week: 0, month: 0 });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const today = toISODate(new Date());

      // Today's appointments
      const apts = await invoke<PaginatedResponse<Appointment>>("list_appointments", {
        filters: { doctor_id: user.id, date_from: today, date_to: today, page: 1, per_page: 50 },
      });
      setTodayAppointments(apts.data.filter((a) => a.status !== "cancelled"));

      // Stats: consultations this month
      const now = new Date();
      const monthStart = toISODate(new Date(now.getFullYear(), now.getMonth(), 1));
      // getDay() returns 0 for Sunday → treat as 7 so weekStart is always Monday
      const dayOfWeek = now.getDay() || 7;
      const weekStart = toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek + 1));

      const [todayStats, weekStats, monthStats] = await Promise.all([
        invoke<PaginatedResponse<{ id: number }>>("list_appointments", {
          filters: { doctor_id: user.id, date_from: today, date_to: today, status: "completed", page: 1, per_page: 1 },
        }),
        invoke<PaginatedResponse<{ id: number }>>("list_appointments", {
          filters: { doctor_id: user.id, date_from: weekStart, date_to: today, status: "completed", page: 1, per_page: 1 },
        }),
        invoke<PaginatedResponse<{ id: number }>>("list_appointments", {
          filters: { doctor_id: user.id, date_from: monthStart, date_to: today, status: "completed", page: 1, per_page: 1 },
        }),
      ]);

      setStats({
        today: todayStats.total,
        week: weekStats.total,
        month: monthStats.total,
      });
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  const TYPE_LABELS: Record<string, string> = {
    consultation: "Consultation",
    control: "Contrôle",
    follow_up: "Suivi",
    emergency: "Urgence",
  };

  return (
    <div className="p-6">
      <h1 className="text-xl font-bold mb-5">Tableau de bord — Dr. {user?.full_name}</h1>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        {[
          { label: "Consultations aujourd'hui", value: stats.today, icon: Stethoscope, color: "text-blue-600" },
          { label: "Cette semaine", value: stats.week, icon: Calendar, color: "text-green-600" },
          { label: "Ce mois", value: stats.month, icon: Users, color: "text-purple-600" },
        ].map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="bg-background border border-border rounded-lg p-4">
            <div className="flex items-center gap-2 mb-1">
              <Icon className={`w-4 h-4 ${color}`} />
              <p className="text-xs text-muted-foreground">{label}</p>
            </div>
            <p className={`text-2xl font-bold ${color}`}>{value}</p>
          </div>
        ))}
      </div>

      {/* Today's patients */}
      <div className="bg-background border border-border rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <h2 className="font-semibold text-sm">Patients du jour</h2>
        </div>

        {loading ? (
          <div className="text-center py-8 text-muted-foreground text-sm">Chargement...</div>
        ) : todayAppointments.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground text-sm">Aucun rendez-vous aujourd'hui.</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted-foreground text-xs border-b border-border bg-muted/50">
                <th className="text-left px-4 py-2.5">Heure</th>
                <th className="text-left px-4 py-2.5">Patient</th>
                <th className="text-left px-4 py-2.5">Type</th>
                <th className="text-left px-4 py-2.5">Statut</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {todayAppointments.map((apt) => {
                const isAbsent = apt.status === "no_show";
                return (
                  <tr
                    key={apt.id}
                    className={`border-b border-border last:border-0 ${
                      isAbsent ? "bg-red-50/50 opacity-70" : "hover:bg-muted/30"
                    }`}
                  >
                    <td className="px-4 py-2.5 font-mono text-xs">
                      {formatTime(apt.start_time)} – {formatTime(apt.end_time)}
                    </td>
                    <td className="px-4 py-2.5">{apt.patient_name ?? <span className="text-muted-foreground">#{apt.patient_id}</span>}</td>
                    <td className="px-4 py-2.5">{TYPE_LABELS[apt.type] ?? apt.type}</td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={apt.status} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {isAbsent ? (
                        <span className="text-xs text-muted-foreground italic">Consultation bloquée</span>
                      ) : (
                        <button
                          onClick={() => navigate(`/patients/${apt.patient_id}`)}
                          className="text-xs text-primary hover:underline"
                        >
                          Ouvrir fiche
                        </button>
                      )}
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
