import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useAuth } from "@/contexts/AuthContext";
import { useNetwork } from "@/contexts/NetworkContext";
import { useNavigate } from "react-router-dom";
import { formatTime, toISODate } from "@/lib/format";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { Appointment } from "@/types/appointment";
import type { PaginatedResponse } from "@/types/patient";

export default function TodayPatients() {
  const { user, token } = useAuth();
  const { isClientMode, apiFetch } = useNetwork();
  const navigate = useNavigate();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const today = toISODate(new Date());
      const result: PaginatedResponse<Appointment> = isClientMode
        ? await apiFetch(
            `/api/appointments?doctor_id=${user.id}&date_from=${today}&date_to=${today}&page=1&per_page=100`,
            token
          )
        : await invoke("list_appointments", {
            filters: { doctor_id: user.id, date_from: today, date_to: today, page: 1, per_page: 100 },
          });
      setAppointments(result.data.filter((a: Appointment) => a.status !== "cancelled" && a.status !== "pending"));
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [user, token, isClientMode, apiFetch]);

  useEffect(() => {
    load();
  }, [load]);

  // Auto-refresh every 30s in client mode to see new appointments from secretary
  useEffect(() => {
    if (!isClientMode) return;
    const id = setInterval(load, 30_000);
    return () => clearInterval(id);
  }, [isClientMode, load]);

  const TYPE_LABELS: Record<string, string> = {
    consultation: "Consultation",
    control: "Contrôle",
    follow_up: "Suivi",
    emergency: "Urgence",
  };

  return (
    <div className="p-6">
      <h1 className="text-xl font-bold mb-4">Patients du jour</h1>

      <div className="bg-background border border-border rounded-lg overflow-hidden">
        {loading ? (
          <div className="text-center py-10 text-muted-foreground text-sm">Chargement...</div>
        ) : appointments.length === 0 ? (
          <div className="text-center py-10 text-muted-foreground text-sm">Aucun rendez-vous aujourd'hui.</div>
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
              {appointments.map((apt) => {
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
                    <td className="px-4 py-2.5">
                      {apt.patient_name ?? <span className="text-muted-foreground">#{apt.patient_id}</span>}
                    </td>
                    <td className="px-4 py-2.5">{TYPE_LABELS[apt.type] ?? apt.type}</td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={apt.status} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {isAbsent ? (
                        <span className="text-xs text-muted-foreground italic">
                          Consultation bloquée
                        </span>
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
