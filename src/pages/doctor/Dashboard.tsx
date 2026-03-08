import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useAuth } from "@/contexts/AuthContext";
import { useNetwork } from "@/contexts/NetworkContext";
import { useNavigate } from "react-router-dom";
import { formatTime, formatTND, toISODate } from "@/lib/format";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { Appointment } from "@/types/appointment";
import type { PaginatedResponse } from "@/types/patient";
import type { Payment } from "@/types/payment";
import { Calendar, Users, Stethoscope, Banknote, ShieldCheck } from "lucide-react";

interface ConsultStats {
  today: number;
  week: number;
  month: number;
}

interface FinancialStats {
  collected_today: number;
  collected_month: number;
  cnam_pending_today: number;
  consultations_month: number;
}

export default function DoctorDashboard() {
  const { user, token } = useAuth();
  const { isClientMode, apiFetch } = useNetwork();
  const navigate = useNavigate();
  const [todayAppointments, setTodayAppointments] = useState<Appointment[]>([]);
  const [consultStats, setConsultStats] = useState<ConsultStats>({ today: 0, week: 0, month: 0 });
  const [financial, setFinancial] = useState<FinancialStats>({
    collected_today: 0,
    collected_month: 0,
    cnam_pending_today: 0,
    consultations_month: 0,
  });
  const [loading, setLoading] = useState(true);

  const [today] = useState(() => toISODate(new Date()));

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const now = new Date();
      const month = today.slice(0, 7);
      const monthStart = toISODate(new Date(now.getFullYear(), now.getMonth(), 1));
      const dayOfWeek = now.getDay() || 7;
      const weekStart = toISODate(
        new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek + 1)
      );

      type CountRes = PaginatedResponse<{ id: number }>;
      type PayRes = PaginatedResponse<Payment>;

      const [apts, todayStats, weekStats, monthStats, todayPay, monthPay] = isClientMode
        ? await Promise.all([
            apiFetch<PaginatedResponse<Appointment>>(
              `/api/appointments?doctor_id=${user.id}&date_from=${today}&date_to=${today}&page=1&per_page=50`,
              token
            ),
            apiFetch<CountRes>(
              `/api/appointments?doctor_id=${user.id}&date_from=${today}&date_to=${today}&status=completed&page=1&per_page=1`,
              token
            ),
            apiFetch<CountRes>(
              `/api/appointments?doctor_id=${user.id}&date_from=${weekStart}&date_to=${today}&status=completed&page=1&per_page=1`,
              token
            ),
            apiFetch<CountRes>(
              `/api/appointments?doctor_id=${user.id}&date_from=${monthStart}&date_to=${today}&status=completed&page=1&per_page=1`,
              token
            ),
            apiFetch<PayRes>(
              `/api/payments/doctor?doctor_id=${user.id}&page=1&per_page=9999&filter_date=${today}&filter_status=paid`,
              token
            ),
            apiFetch<PayRes>(
              `/api/payments/doctor?doctor_id=${user.id}&page=1&per_page=9999&filter_month=${month}&filter_status=paid`,
              token
            ),
          ])
        : await Promise.all([
            invoke<PaginatedResponse<Appointment>>("list_appointments", {
              filters: { doctor_id: user.id, date_from: today, date_to: today, page: 1, per_page: 50 },
            }),
            invoke<CountRes>("list_appointments", {
              filters: { doctor_id: user.id, date_from: today, date_to: today, status: "completed", page: 1, per_page: 1 },
            }),
            invoke<CountRes>("list_appointments", {
              filters: { doctor_id: user.id, date_from: weekStart, date_to: today, status: "completed", page: 1, per_page: 1 },
            }),
            invoke<CountRes>("list_appointments", {
              filters: { doctor_id: user.id, date_from: monthStart, date_to: today, status: "completed", page: 1, per_page: 1 },
            }),
            invoke<PayRes>("list_doctor_payments", {
              doctorId: user.id, page: 1, perPage: 9999,
              filterDate: today, filterMonth: null, filterStatus: "paid",
            }),
            invoke<PayRes>("list_doctor_payments", {
              doctorId: user.id, page: 1, perPage: 9999,
              filterDate: null, filterMonth: month, filterStatus: "paid",
            }),
          ]);

      setTodayAppointments(
        (apts as PaginatedResponse<Appointment>).data.filter(
          (a) => a.status !== "cancelled" && a.status !== "pending"
        )
      );

      setConsultStats({
        today: (todayStats as CountRes).total,
        week: (weekStats as CountRes).total,
        month: (monthStats as CountRes).total,
      });

      const todayPayments = (todayPay as PayRes).data;
      const monthPayments = (monthPay as PayRes).data;

      setFinancial({
        collected_today: todayPayments.reduce(
          (s, p) => s + (p.is_cnam && !p.cnam_paid_at ? p.amount - p.cnam_amount : p.amount), 0
        ),
        collected_month: monthPayments.reduce(
          (s, p) => s + (p.is_cnam && !p.cnam_paid_at ? p.amount - p.cnam_amount : p.amount), 0
        ),
        cnam_pending_today: todayPayments
          .filter((p) => p.is_cnam && !p.cnam_paid_at)
          .reduce((s, p) => s + p.cnam_amount, 0),
        consultations_month: (monthStats as CountRes).total,
      });
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [user, token, today, isClientMode, apiFetch]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!isClientMode) return;
    const id = setInterval(load, 10_000);
    return () => clearInterval(id);
  }, [isClientMode, load]);

  useEffect(() => {
    if (!isClientMode) return;
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [isClientMode, load]);

  const TYPE_LABELS: Record<string, string> = {
    consultation: "Consultation",
    control: "Contrôle",
    follow_up: "Suivi",
    emergency: "Urgence",
  };

  return (
    <div className="p-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Tableau de bord</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          Dr. {user?.full_name} —{" "}
          {new Date().toLocaleDateString("fr-TN", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
        </p>
      </div>

      {/* Row 1 — Activité */}
      <div className="grid grid-cols-3 gap-4 mb-3">
        <StatCard
          icon={<Stethoscope className="w-5 h-5 text-blue-600" />}
          label="Consultations aujourd'hui"
          value={consultStats.today}
          loading={loading}
        />
        <StatCard
          icon={<Calendar className="w-5 h-5 text-green-600" />}
          label="Cette semaine"
          value={consultStats.week}
          loading={loading}
        />
        <StatCard
          icon={<Users className="w-5 h-5 text-purple-600" />}
          label="Ce mois"
          value={consultStats.month}
          loading={loading}
        />
      </div>

      {/* Row 2 — Finances */}
      <div className="grid grid-cols-3 gap-4 mb-3">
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

      {/* Row 3 — CNAM en attente (si > 0) */}
      {financial.cnam_pending_today > 0 && (
        <div className="mb-4">
          <StatCardMoney
            icon={<ShieldCheck className="w-5 h-5 text-amber-600" />}
            label="Part CNAM en attente (aujourd'hui)"
            value={financial.cnam_pending_today}
            loading={loading}
            color="text-amber-600"
          />
        </div>
      )}

      {/* Patients du jour */}
      <div className="bg-background border border-border rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <h2 className="font-semibold">Patients du jour</h2>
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
                    <td className="px-4 py-2.5">
                      {apt.patient_name ?? <span className="text-muted-foreground">#{apt.patient_id}</span>}
                    </td>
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

function StatCard({
  icon, label, value, loading,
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
  icon, label, value, loading, color,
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
