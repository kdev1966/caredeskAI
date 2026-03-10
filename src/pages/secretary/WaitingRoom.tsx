import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { formatTime, toISODate } from "@/lib/format";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DailyPrintView } from "@/components/DailyPrintView";
import type { Appointment, AppointmentStatus } from "@/types/appointment";
import { Clock, UserCheck, Stethoscope, RefreshCw, Printer } from "lucide-react";

export default function WaitingRoom() {
  const { token } = useAuth();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(new Date());
  const [showPrint, setShowPrint] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await invoke<{ data: Appointment[] }>("list_appointments", {
        filters: { date: toISODate(new Date()), per_page: 200, page: 1 },
      });
      setAppointments(result.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    // Refresh every 30s
    const interval = setInterval(() => {
      load();
      setNow(new Date());
    }, 30_000);
    return () => clearInterval(interval);
  }, [load]);

  // Update "now" every minute for wait timer
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const updateStatus = async (id: number, status: AppointmentStatus) => {
    try {
      await invoke("update_appointment_status", { token, id, status });
      toast.success(
        status === "arrived" ? "Patient marqué arrivé." :
        status === "in_progress" ? "Consultation démarrée." :
        status === "completed" ? "Consultation terminée." :
        "Statut mis à jour."
      );
      load();
    } catch (err) {
      toast.error(String(err));
    }
  };

  // Filter: only show today's active appointments (not cancelled/no_show)
  const waiting = appointments
    .filter((a) => a.status === "arrived")
    .sort((a, b) => (a.arrived_at ?? a.start_time).localeCompare(b.arrived_at ?? b.start_time));

  const inProgress = appointments.filter((a) => a.status === "in_progress");

  const upcoming = appointments
    .filter((a) => a.status === "pending" || a.status === "confirmed")
    .sort((a, b) => a.start_time.localeCompare(b.start_time));

  const completed = appointments
    .filter((a) => a.status === "completed")
    .sort((a, b) => a.start_time.localeCompare(b.start_time));

  const getWaitMinutes = (arrivedAt: string | null): number => {
    if (!arrivedAt) return 0;
    const timePart = arrivedAt.includes("T") ? arrivedAt.split("T")[1] : arrivedAt;
    const arrived = new Date(`${toISODate(new Date())}T${timePart}`);
    if (isNaN(arrived.getTime())) return 0;
    return Math.max(0, Math.floor((now.getTime() - arrived.getTime()) / 60_000));
  };

  const formatWait = (minutes: number): string => {
    if (minutes < 1) return "< 1 min";
    if (minutes < 60) return `${minutes} min`;
    return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
  };

  if (loading) {
    return <div className="p-8 text-center text-muted-foreground text-sm">Chargement...</div>;
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Salle d'attente</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {new Date().toLocaleDateString("fr-TN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setShowPrint(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-border rounded-md hover:bg-muted"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimer
          </button>
          <button
            onClick={() => { setLoading(true); load(); }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-border rounded-md hover:bg-muted"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Actualiser
          </button>
        </div>
      </div>

      {/* Stats cards */}
      <div className="grid grid-cols-4 gap-4">
        <StatCard icon={Clock} label="En attente" value={waiting.length} color="text-orange-600 bg-orange-50 border-orange-200" />
        <StatCard icon={Stethoscope} label="En consultation" value={inProgress.length} color="text-purple-600 bg-purple-50 border-purple-200" />
        <StatCard icon={UserCheck} label="Terminés" value={completed.length} color="text-green-600 bg-green-50 border-green-200" />
        <StatCard icon={Clock} label="À venir" value={upcoming.length} color="text-blue-600 bg-blue-50 border-blue-200" />
      </div>

      {/* In progress */}
      {inProgress.length > 0 && (
        <Section title="En consultation" count={inProgress.length} color="purple">
          {inProgress.map((a) => (
            <PatientRow key={a.id} apt={a} now={now} getWaitMinutes={getWaitMinutes} formatWait={formatWait}>
              <button
                onClick={() => updateStatus(a.id, "completed")}
                className="px-3 py-1 text-xs bg-green-600 text-white rounded-md hover:bg-green-700"
              >
                Terminer
              </button>
            </PatientRow>
          ))}
        </Section>
      )}

      {/* Waiting */}
      <Section title="En attente" count={waiting.length} color="orange">
        {waiting.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">Aucun patient en attente</p>
        ) : (
          waiting.map((a) => (
            <PatientRow key={a.id} apt={a} now={now} getWaitMinutes={getWaitMinutes} formatWait={formatWait}>
              <button
                onClick={() => updateStatus(a.id, "in_progress")}
                className="px-3 py-1 text-xs bg-purple-600 text-white rounded-md hover:bg-purple-700"
              >
                Démarrer consultation
              </button>
            </PatientRow>
          ))
        )}
      </Section>

      {/* Upcoming */}
      <Section title="À venir" count={upcoming.length} color="blue">
        {upcoming.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">Aucun rendez-vous à venir</p>
        ) : (
          upcoming.map((a) => (
            <PatientRow key={a.id} apt={a} now={now} getWaitMinutes={getWaitMinutes} formatWait={formatWait}>
              <button
                onClick={() => updateStatus(a.id, "arrived")}
                className="px-3 py-1 text-xs bg-orange-500 text-white rounded-md hover:bg-orange-600"
              >
                Marquer arrivé
              </button>
            </PatientRow>
          ))
        )}
      </Section>

      {/* Completed (collapsible) */}
      {completed.length > 0 && (
        <Section title="Terminés" count={completed.length} color="green" collapsible>
          {completed.map((a) => (
            <PatientRow key={a.id} apt={a} now={now} getWaitMinutes={getWaitMinutes} formatWait={formatWait} />
          ))}
        </Section>
      )}

      {showPrint && (
        <DailyPrintView
          date={new Date()}
          appointments={appointments}
          onClose={() => setShowPrint(false)}
        />
      )}
    </div>
  );
}

function StatCard({ icon: Icon, label, value, color }: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className={`flex items-center gap-3 p-4 rounded-lg border ${color}`}>
      <Icon className="w-5 h-5 shrink-0" />
      <div>
        <p className="text-2xl font-bold">{value}</p>
        <p className="text-xs opacity-80">{label}</p>
      </div>
    </div>
  );
}

function Section({ title, count, color, collapsible, children }: {
  title: string;
  count: number;
  color: string;
  collapsible?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(!collapsible);
  const dotColor = color === "orange" ? "bg-orange-500" : color === "purple" ? "bg-purple-500" : color === "green" ? "bg-green-500" : "bg-blue-500";

  return (
    <div className="bg-background border border-border rounded-lg">
      <button
        onClick={collapsible ? () => setOpen(!open) : undefined}
        className={`w-full flex items-center gap-2 px-4 py-3 text-sm font-semibold ${collapsible ? "cursor-pointer hover:bg-muted/50" : "cursor-default"}`}
      >
        <span className={`w-2 h-2 rounded-full ${dotColor}`} />
        {title}
        <span className="text-xs text-muted-foreground font-normal">({count})</span>
        {collapsible && <span className="ml-auto text-xs text-muted-foreground">{open ? "▲" : "▼"}</span>}
      </button>
      {open && <div className="border-t border-border divide-y divide-border">{children}</div>}
    </div>
  );
}

function PatientRow({ apt, now, getWaitMinutes, formatWait, children }: {
  apt: Appointment;
  now: Date;
  getWaitMinutes: (arrivedAt: string | null) => number;
  formatWait: (minutes: number) => string;
  children?: React.ReactNode;
}) {
  const waitMin = apt.status === "arrived" ? getWaitMinutes(apt.arrived_at) : 0;
  const isLongWait = waitMin > 30;
  void now; // used indirectly via getWaitMinutes

  return (
    <div className="flex items-center gap-4 px-4 py-3">
      <div className="flex-1 min-w-0">
        <p className="font-medium text-sm truncate">
          {apt.patient_name ?? `Patient #${apt.patient_id}`}
        </p>
        <div className="flex items-center gap-3 mt-0.5">
          <span className="text-xs text-muted-foreground">
            {formatTime(apt.start_time)} – {formatTime(apt.end_time)}
          </span>
          {apt.reason && (
            <span className="text-xs text-muted-foreground">• {apt.reason}</span>
          )}
        </div>
      </div>

      {apt.status === "arrived" && (
        <div className={`text-xs font-medium px-2 py-1 rounded ${isLongWait ? "bg-red-100 text-red-700" : "bg-orange-100 text-orange-700"}`}>
          <Clock className="w-3 h-3 inline mr-1" />
          {formatWait(waitMin)}
        </div>
      )}

      <StatusBadge status={apt.status} />

      <div className="flex gap-2 shrink-0">
        {children}
      </div>
    </div>
  );
}
