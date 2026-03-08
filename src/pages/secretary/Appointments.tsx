import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { formatTime, toISODate, addDays, startOfWeek, formatDateShort } from "@/lib/format";
import { IS_PRO } from "@/lib/edition";
import type { Appointment, AppointmentStatus } from "@/types/appointment";
import type { Patient } from "@/types/patient";
import type { User } from "@/types/user";
import type { CabinetSettings } from "@/types/cabinet";
import { ChevronLeft, ChevronRight, Plus, X } from "lucide-react";

type ViewMode = "day" | "week" | "month";
const HOURS = Array.from({ length: 11 }, (_, i) => i + 8); // 8h → 18h
const STATUS_BG: Record<AppointmentStatus, string> = {
  pending: "bg-yellow-100 border-yellow-300 text-yellow-900",
  confirmed: "bg-blue-100 border-blue-300 text-blue-900",
  completed: "bg-green-100 border-green-300 text-green-900",
  cancelled: "bg-red-100 border-red-300 text-red-500 line-through opacity-60",
  no_show: "bg-gray-100 border-gray-300 text-gray-500",
};

export default function AppointmentsPage() {
  const { token } = useAuth();
  const [viewMode, setViewMode] = useState<ViewMode>("week");
  const [currentDate, setCurrentDate] = useState(new Date());
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [selectedApt, setSelectedApt] = useState<Appointment | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [prefilledDate, setPrefilledDate] = useState<string>("");
  const [prefilledTime, setPrefilledTime] = useState<string>("");
  const [paymentApt, setPaymentApt] = useState<Appointment | null>(null);

  // For week view, normalize to Monday
  const weekStart = startOfWeek(currentDate);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const loadAppointments = useCallback(async () => {
    setLoading(true);
    try {
      if (viewMode === "day") {
        const result = await invoke<{ data: Appointment[] }>("list_appointments", {
          filters: { date: toISODate(currentDate), per_page: 100, page: 1 },
        });
        setAppointments(result.data);
      } else if (viewMode === "week") {
        const ws = startOfWeek(currentDate);
        const result = await invoke<{ data: Appointment[] }>("list_appointments", {
          filters: {
            date_from: toISODate(ws),
            date_to: toISODate(addDays(ws, 6)),
            per_page: 200,
            page: 1,
          },
        });
        setAppointments(result.data);
      } else {
        // Month: get full month
        const y = currentDate.getFullYear();
        const m = String(currentDate.getMonth() + 1).padStart(2, "0");
        const from = `${y}-${m}-01`;
        const nextMonth = new Date(y, currentDate.getMonth() + 1, 1);
        const to = toISODate(new Date(nextMonth.getTime() - 1));
        const result = await invoke<{ data: Appointment[] }>("list_appointments", {
          filters: { date_from: from, date_to: to, per_page: 200, page: 1 },
        });
        setAppointments(result.data);
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  }, [viewMode, currentDate]);

  useEffect(() => {
    loadAppointments();
  }, [loadAppointments]);

  const navigate = (dir: 1 | -1) => {
    const d = new Date(currentDate);
    if (viewMode === "day") d.setDate(d.getDate() + dir);
    else if (viewMode === "week") d.setDate(d.getDate() + dir * 7);
    else d.setMonth(d.getMonth() + dir);
    setCurrentDate(d);
  };

  const handleSlotClick = (date: string, time: string) => {
    setSelectedApt(null);
    setPrefilledDate(date);
    setPrefilledTime(time);
    setFormOpen(true);
  };

  const handleAptClick = (apt: Appointment) => {
    setSelectedApt(apt);
    setFormOpen(true);
  };

  const handleCancel = async () => {
    if (!selectedApt) return;
    try {
      await invoke("cancel_appointment", { token, id: selectedApt.id });
      toast.success("Rendez-vous annulé.");
      setCancelOpen(false);
      setFormOpen(false);
      loadAppointments();
    } catch (err) {
      toast.error(String(err));
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-3 p-4 border-b border-border bg-background">
        <div className="flex items-center gap-1">
          <button onClick={() => navigate(-1)} className="p-1.5 rounded border border-border hover:bg-muted">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button onClick={() => setCurrentDate(new Date())} className="px-3 py-1.5 text-xs border border-border rounded hover:bg-muted">
            Aujourd'hui
          </button>
          <button onClick={() => navigate(1)} className="p-1.5 rounded border border-border hover:bg-muted">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <h2 className="font-semibold text-sm flex-1">
          {viewMode === "day" && currentDate.toLocaleDateString("fr-TN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          {viewMode === "week" && `Semaine du ${weekStart.toLocaleDateString("fr-TN", { day: "numeric", month: "long" })}`}
          {viewMode === "month" && currentDate.toLocaleDateString("fr-TN", { month: "long", year: "numeric" })}
        </h2>
        <div className="flex border border-border rounded-md overflow-hidden text-xs">
          {(["day", "week", "month"] as ViewMode[]).map((v) => (
            <button
              key={v}
              onClick={() => setViewMode(v)}
              className={`px-3 py-1.5 ${viewMode === v ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
            >
              {v === "day" ? "Jour" : v === "week" ? "Semaine" : "Mois"}
            </button>
          ))}
        </div>
        <button
          onClick={() => { setSelectedApt(null); setPrefilledDate(toISODate(currentDate)); setPrefilledTime(""); setFormOpen(true); }}
          className="flex items-center gap-1 px-3 py-1.5 text-xs bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
        >
          <Plus className="w-3.5 h-3.5" />
          Nouveau RDV
        </button>
      </div>

      {/* Calendar body */}
      <div className="flex-1 overflow-auto">
        {loading && <div className="p-8 text-center text-muted-foreground text-sm">Chargement...</div>}

        {!loading && viewMode === "day" && (
          <DayView
            date={currentDate}
            appointments={appointments.filter((a) => a.date === toISODate(currentDate))}
            onSlotClick={(time) => handleSlotClick(toISODate(currentDate), time)}
            onAptClick={handleAptClick}
          />
        )}

        {!loading && viewMode === "week" && (
          <WeekView
            days={weekDays}
            appointments={appointments}
            onSlotClick={handleSlotClick}
            onAptClick={handleAptClick}
          />
        )}

        {!loading && viewMode === "month" && (
          <MonthView
            date={currentDate}
            appointments={appointments}
            onDayClick={(d) => { setCurrentDate(d); setViewMode("day"); }}
          />
        )}
      </div>

      {/* Appointment form */}
      {formOpen && (
        <AppointmentFormDialog
          appointment={selectedApt}
          token={token!}
          prefilledDate={prefilledDate}
          prefilledTime={prefilledTime}
          onClose={() => setFormOpen(false)}
          onSaved={(apt, prePayment) => {
            setFormOpen(false);
            loadAppointments();
            if (apt.status === "completed" || prePayment) setPaymentApt(apt);
          }}
          onCancelRequest={() => setCancelOpen(true)}
          onCollect={(apt) => { setFormOpen(false); setPaymentApt(apt); }}
        />
      )}

      <ConfirmDialog
        open={cancelOpen}
        title="Annuler le rendez-vous"
        message="Confirmer l'annulation de ce rendez-vous ?"
        confirmLabel="Annuler le RDV"
        onConfirm={handleCancel}
        onCancel={() => setCancelOpen(false)}
      />

      {paymentApt && (
        <PaymentCollectionModal
          appointment={paymentApt}
          onClose={() => setPaymentApt(null)}
          onDone={() => setPaymentApt(null)}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
function DayView({ date, appointments, onSlotClick, onAptClick }: {
  date: Date;
  appointments: Appointment[];
  onSlotClick: (time: string) => void;
  onAptClick: (apt: Appointment) => void;
}) {
  return (
    <div className="min-w-[400px]">
      <div className="flex">
        <div className="w-14 shrink-0" />
        <div className="flex-1 border-l border-border text-xs text-center py-1 font-medium bg-muted/30">
          {date.toLocaleDateString("fr-TN", { weekday: "long", day: "numeric", month: "short" })}
        </div>
      </div>
      {HOURS.map((h) => {
        const timeSlot = `${String(h).padStart(2, "0")}:00`;
        const slotApts = appointments.filter(
          (a) => a.start_time >= timeSlot && a.start_time < `${String(h + 1).padStart(2, "0")}:00`
        );
        return (
          <div key={h} className="flex border-b border-border min-h-[50px]">
            <div className="w-14 shrink-0 text-xs text-muted-foreground px-2 pt-1">{timeSlot}</div>
            <div
              className="flex-1 border-l border-border relative cursor-pointer hover:bg-muted/20 p-1"
              onClick={() => onSlotClick(timeSlot)}
            >
              {slotApts.map((a) => (
                <AptBlock key={a.id} apt={a} onClick={onAptClick} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function WeekView({ days, appointments, onSlotClick, onAptClick }: {
  days: Date[];
  appointments: Appointment[];
  onSlotClick: (date: string, time: string) => void;
  onAptClick: (apt: Appointment) => void;
}) {
  return (
    <div className="min-w-[700px]">
      <div className="flex border-b border-border">
        <div className="w-14 shrink-0" />
        {days.map((d) => (
          <div key={d.toISOString()} className="flex-1 text-xs text-center py-1.5 font-medium border-l border-border bg-muted/30">
            {formatDateShort(d)}
          </div>
        ))}
      </div>
      {HOURS.map((h) => {
        const timeSlot = `${String(h).padStart(2, "0")}:00`;
        return (
          <div key={h} className="flex border-b border-border min-h-[50px]">
            <div className="w-14 shrink-0 text-xs text-muted-foreground px-2 pt-1">{timeSlot}</div>
            {days.map((d) => {
              const dateStr = toISODate(d);
              const slotApts = appointments.filter(
                (a) =>
                  a.date === dateStr &&
                  a.start_time >= timeSlot &&
                  a.start_time < `${String(h + 1).padStart(2, "0")}:00`
              );
              return (
                <div
                  key={dateStr}
                  className="flex-1 border-l border-border relative cursor-pointer hover:bg-muted/20 p-0.5"
                  onClick={() => onSlotClick(dateStr, timeSlot)}
                >
                  {slotApts.map((a) => (
                    <AptBlock key={a.id} apt={a} onClick={onAptClick} compact />
                  ))}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

function MonthView({ date, appointments, onDayClick }: {
  date: Date;
  appointments: Appointment[];
  onDayClick: (d: Date) => void;
}) {
  const year = date.getFullYear();
  const month = date.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startPad = (firstDay.getDay() + 6) % 7; // Monday = 0
  const days: (Date | null)[] = [
    ...Array(startPad).fill(null),
    ...Array.from({ length: lastDay.getDate() }, (_, i) => new Date(year, month, i + 1)),
  ];
  const today = toISODate(new Date());

  return (
    <div className="p-4">
      <div className="grid grid-cols-7 gap-1 mb-1">
        {["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((d) => (
          <div key={d} className="text-xs text-center text-muted-foreground py-1">{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {days.map((d, i) => {
          if (!d) return <div key={i} />;
          const dateStr = toISODate(d);
          const dayApts = appointments.filter((a) => a.date === dateStr);
          const isToday = dateStr === today;
          return (
            <div
              key={dateStr}
              onClick={() => onDayClick(d)}
              className={`min-h-[70px] p-1.5 border rounded cursor-pointer transition-colors ${
                isToday ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"
              }`}
            >
              <div className={`text-xs font-medium mb-1 ${isToday ? "text-primary" : ""}`}>
                {d.getDate()}
              </div>
              <div className="space-y-0.5">
                {dayApts.slice(0, 3).map((a) => (
                  <div
                    key={a.id}
                    onClick={(e) => { e.stopPropagation(); }}
                    className={`text-xs px-1 rounded truncate border ${STATUS_BG[a.status as AppointmentStatus] ?? "bg-gray-100"}`}
                  >
                    {formatTime(a.start_time)}
                  </div>
                ))}
                {dayApts.length > 3 && (
                  <div className="text-xs text-muted-foreground px-1">+{dayApts.length - 3}</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AptBlock({ apt, onClick, compact = false }: {
  apt: Appointment;
  onClick: (apt: Appointment) => void;
  compact?: boolean;
}) {
  return (
    <div
      onClick={(e) => { e.stopPropagation(); onClick(apt); }}
      className={`text-xs border rounded px-1 py-0.5 cursor-pointer mb-0.5 truncate ${STATUS_BG[apt.status as AppointmentStatus] ?? "bg-gray-100 border-gray-300"}`}
    >
      {!compact && <span className="font-medium">{formatTime(apt.start_time)}</span>} {apt.patient_name ?? `#${apt.patient_id}`}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
interface AppointmentFormDialogProps {
  appointment: Appointment | null;
  token: string;
  prefilledDate: string;
  prefilledTime: string;
  onClose: () => void;
  onSaved: (apt: Appointment, prePayment: boolean) => void;
  onCancelRequest: () => void;
  onCollect?: (apt: Appointment) => void;
}

const APT_DURATIONS: Record<string, number> = {
  consultation: 30,
  control: 15,
  follow_up: 20,
  emergency: 30,
};

function AppointmentFormDialog({
  appointment,
  token,
  prefilledDate,
  prefilledTime,
  onClose,
  onSaved,
  onCancelRequest,
  onCollect,
}: AppointmentFormDialogProps) {
  const isEdit = !!appointment;
  const [loading, setLoading] = useState(false);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [doctors, setDoctors] = useState<User[]>([]);
  const [patientSearch, setPatientSearch] = useState("");
  const [selectedPatientName, setSelectedPatientName] = useState(appointment?.patient_name ?? "");
  const [showQuickCreate, setShowQuickCreate] = useState(false);
  const [prePayment, setPrePayment] = useState(false);
  const [form, setForm] = useState({
    patient_id: appointment?.patient_id?.toString() ?? "",
    doctor_id: appointment?.doctor_id?.toString() ?? "",
    date: appointment?.date ?? prefilledDate,
    start_time: appointment?.start_time ?? prefilledTime,
    end_time: appointment?.end_time ?? (prefilledTime ? addMinutes(prefilledTime, 30) : ""),
    appointment_type: appointment?.type ?? "consultation",
    status: appointment?.status ?? "pending",
    fee: appointment?.fee?.toFixed(3) ?? "",
    notes: appointment?.notes ?? "",
  });

  // Pre-fill fee from cabinet settings for new appointments
  useEffect(() => {
    if (isEdit) return;
    invoke<CabinetSettings>("get_cabinet_settings")
      .then((s) => {
        if (s.consultation_fee > 0) {
          setForm((f) => ({ ...f, fee: f.fee || s.consultation_fee.toFixed(3) }));
        }
      })
      .catch((err) => { console.error(err); });
  }, [isEdit]);

  useEffect(() => {
    if (patientSearch.length >= 2) {
      invoke<{ data: Patient[] }>("search_patients", { query: patientSearch, page: 1, perPage: 10 })
        .then((r) => setPatients(r.data))
        .catch((err) => { console.error(err); });
    } else {
      setPatients([]);
    }
  }, [patientSearch]);

  useEffect(() => {
    invoke<User[]>("list_users")
      .then((users) => {
        const docs = users.filter((u) => u.role === "doctor" && u.is_active);
        setDoctors(docs);
        // Auto-select if only one doctor and no appointment pre-selected
        if (!appointment && docs.length === 1) {
          setForm((f) => ({ ...f, doctor_id: docs[0].id.toString() }));
        }
      })
      .catch((err) => { console.error(err); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectPatient = (p: Patient) => {
    setForm((f) => ({ ...f, patient_id: p.id.toString() }));
    setSelectedPatientName(`${p.last_name} ${p.first_name}`);
    setPatientSearch("");
    setPatients([]);
  };

  const set = (field: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const value = e.target.value;
    setForm((f) => {
      const next = { ...f, [field]: value };
      // Auto-calculate end time when type or start_time changes
      if ((field === "appointment_type" || field === "start_time") && next.start_time) {
        const dur = APT_DURATIONS[next.appointment_type] ?? 30;
        next.end_time = addMinutes(next.start_time, dur);
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      let saved: Appointment;
      if (isEdit) {
        saved = await invoke<Appointment>("update_appointment", {
          token,
          id: appointment.id,
          data: {
            patient_id: Number(form.patient_id),
            doctor_id: Number(form.doctor_id),
            date: form.date,
            start_time: form.start_time,
            end_time: form.end_time,
            appointment_type: form.appointment_type,
            status: form.status,
            fee: form.fee ? parseFloat(form.fee) : undefined,
            notes: form.notes || null,
          },
        });
        toast.success("Rendez-vous modifié.");
      } else {
        saved = await invoke<Appointment>("create_appointment", {
          token,
          data: {
            patient_id: Number(form.patient_id),
            doctor_id: Number(form.doctor_id),
            date: form.date,
            start_time: form.start_time,
            end_time: form.end_time,
            appointment_type: form.appointment_type,
            fee: form.fee ? parseFloat(form.fee) : undefined,
            notes: form.notes || null,
          },
        });
        toast.success("Rendez-vous créé.");
      }
      onSaved(saved, !isEdit && prePayment);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-background rounded-lg border border-border shadow-lg w-full max-w-md mx-4">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <h2 className="font-semibold">{isEdit ? "Modifier le RDV" : "Nouveau rendez-vous"}</h2>
          <button onClick={onClose}><X className="w-4 h-4 text-muted-foreground" /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          {/* Patient search */}
          <div className="relative">
            <label className="block text-xs font-medium text-muted-foreground mb-1">Patient *</label>
            {form.patient_id && !patientSearch ? (
              <div className="flex items-center gap-2">
                <span className="flex-1 px-3 py-1.5 border border-border rounded-md bg-muted/50 text-sm font-medium">
                  {selectedPatientName || `Patient #${form.patient_id}`}
                </span>
                <button
                  type="button"
                  onClick={() => { setForm((f) => ({ ...f, patient_id: "" })); setSelectedPatientName(""); }}
                  className="text-xs text-muted-foreground hover:text-destructive underline"
                >
                  Changer
                </button>
              </div>
            ) : (
              <>
                <input
                  className={inputClass}
                  placeholder="Rechercher par nom, téléphone, CIN..."
                  value={patientSearch}
                  onChange={(e) => setPatientSearch(e.target.value)}
                  autoFocus={!isEdit}
                />
                {patientSearch.length >= 2 && (
                  <div className="absolute z-10 left-0 right-0 border border-border rounded-md mt-1 bg-background shadow-md max-h-48 overflow-auto">
                    {patients.map((p) => (
                      <div
                        key={p.id}
                        onClick={() => selectPatient(p)}
                        className="px-3 py-2 text-sm hover:bg-muted cursor-pointer flex items-center justify-between"
                      >
                        <span className="font-medium">{p.last_name} {p.first_name}</span>
                        <span className="text-xs text-muted-foreground">{p.phone ?? p.ref_number}</span>
                      </div>
                    ))}
                    <div
                      onClick={() => setShowQuickCreate(true)}
                      className="px-3 py-2 text-sm text-primary font-medium hover:bg-primary/10 cursor-pointer border-t border-border flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Nouveau patient "{patientSearch}"
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Doctor selector */}
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Médecin *</label>
            {doctors.length === 0 ? (
              <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                Aucun médecin configuré. Veuillez redémarrer l'application ou contacter l'administrateur.
              </p>
            ) : !IS_PRO && doctors.length === 1 ? (
              <p className="px-3 py-1.5 border border-border rounded-md bg-muted/50 text-sm font-medium">
                Dr. {doctors[0].full_name}
              </p>
            ) : (
              <select className={inputClass} value={form.doctor_id} onChange={set("doctor_id")} required>
                <option value="">— Sélectionner un médecin —</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id.toString()}>Dr. {d.full_name}</option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Date *</label>
              <input type="date" className={inputClass} value={form.date} onChange={set("date")} required />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Type</label>
              <select className={inputClass} value={form.appointment_type} onChange={set("appointment_type")}>
                <option value="consultation">Consultation (30 min)</option>
                <option value="control">Contrôle (15 min)</option>
                <option value="follow_up">Suivi (20 min)</option>
                <option value="emergency">Urgence (30 min)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Heure début *</label>
              <input type="time" className={inputClass} value={form.start_time} onChange={set("start_time")} required />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Heure fin *</label>
              <input type="time" className={inputClass} value={form.end_time} onChange={set("end_time")} required />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Honoraires (TND)</label>
              <input type="number" step="0.001" className={inputClass} value={form.fee} onChange={set("fee")} placeholder="0.000" />
            </div>
            {isEdit && (
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Statut</label>
                <select className={inputClass} value={form.status} onChange={set("status")}>
                  <option value="pending">En attente</option>
                  <option value="confirmed">Confirmé</option>
                  <option value="completed">Terminé</option>
                  <option value="no_show">Absent</option>
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Notes</label>
            <textarea className={`${inputClass} resize-none`} rows={2} value={form.notes} onChange={set("notes")} />
          </div>

          {!isEdit && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="pre_payment"
                checked={prePayment}
                onChange={(e) => setPrePayment(e.target.checked)}
                className="rounded"
              />
              <label htmlFor="pre_payment" className="text-xs text-muted-foreground cursor-pointer">
                Encaissement immédiat (patient présent)
              </label>
            </div>
          )}

          <div className="flex justify-between gap-2 pt-2 border-t border-border">
            <div>
              {isEdit && (
                <button
                  type="button"
                  onClick={onCancelRequest}
                  className="px-3 py-1.5 text-xs text-destructive border border-red-200 rounded-md hover:bg-red-50"
                >
                  Annuler le RDV
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="px-3 py-1.5 text-xs border border-border rounded-md hover:bg-muted">
                Fermer
              </button>
              {isEdit && form.status === "completed" && onCollect && (
                <button
                  type="button"
                  onClick={() => onCollect(appointment!)}
                  className="px-3 py-1.5 text-xs bg-green-600 text-white rounded-md hover:bg-green-700 font-medium"
                >
                  Encaisser
                </button>
              )}
              <button
                type="submit"
                disabled={loading || !form.patient_id || !form.doctor_id}
                className="px-3 py-1.5 text-xs bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
              >
                {loading ? "..." : isEdit ? "Modifier" : "Créer"}
              </button>
            </div>
          </div>
        </form>
        {showQuickCreate && (
          <QuickCreatePatientModal
            initialName={patientSearch}
            token={token}
            onCreated={(p) => { selectPatient(p); setShowQuickCreate(false); }}
            onClose={() => setShowQuickCreate(false)}
          />
        )}
      </div>
    </div>
  );
}

// ─── Quick patient creation (from appointment form) ──────────────────────────

function QuickCreatePatientModal({
  initialName,
  token,
  onCreated,
  onClose,
}: {
  initialName: string;
  token: string;
  onCreated: (p: Patient) => void;
  onClose: () => void;
}) {
  // Try to split "Ben Ali Mohamed" → last_name="Ben Ali", first_name="Mohamed"
  const parts = initialName.trim().split(/\s+/);
  const guessedFirst = parts.length > 1 ? parts[parts.length - 1] : "";
  const guessedLast = parts.length > 1 ? parts.slice(0, -1).join(" ") : parts[0] ?? "";

  const [form, setForm] = useState({ last_name: guessedLast, first_name: guessedFirst, phone: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.last_name.trim() || !form.first_name.trim()) return;
    setSaving(true);
    setError("");
    try {
      const patient = await invoke<Patient>("create_patient", {
        data: {
          last_name: form.last_name.trim(),
          first_name: form.first_name.trim(),
          phone: form.phone.trim() || undefined,
          insurance_type: "private",
        },
        token,
      });
      onCreated(patient);
    } catch (err) {
      setError(String(err));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/20" onClick={onClose} />
      <div className="relative bg-background border border-border rounded-lg shadow-xl w-full max-w-sm mx-4 p-5">
        <h3 className="font-semibold mb-1">Nouveau patient</h3>
        <p className="text-xs text-muted-foreground mb-4">Fiche minimale — à compléter lors de la visite</p>

        {error && (
          <div className="mb-3 px-3 py-2 rounded-md bg-destructive/10 text-destructive text-xs">{error}</div>
        )}

        <form onSubmit={submit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Nom *</label>
              <input
                autoFocus
                required
                value={form.last_name}
                onChange={(e) => setForm((f) => ({ ...f, last_name: e.target.value }))}
                className={inputClass}
                placeholder="BEN ALI"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Prénom *</label>
              <input
                required
                value={form.first_name}
                onChange={(e) => setForm((f) => ({ ...f, first_name: e.target.value }))}
                className={inputClass}
                placeholder="Mohamed"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Téléphone</label>
            <input
              type="tel"
              value={form.phone}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              className={inputClass}
              placeholder="XX XXX XXX"
            />
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 border border-border rounded-md px-3 py-1.5 text-sm hover:bg-muted"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm hover:bg-primary/90 disabled:opacity-50"
            >
              {saving ? "Création..." : "Créer et sélectionner"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + minutes;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

const inputClass =
  "w-full px-3 py-1.5 border border-border rounded-md bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary";

// ─── Payment collection modal ─────────────────────────────────────────────────

function PaymentCollectionModal({
  appointment,
  onClose,
  onDone,
}: {
  appointment: Appointment;
  onClose: () => void;
  onDone: () => void;
}) {
  const isCnamFamille = appointment.insurance_type === "cnam_famille";
  const isCnamRemboursement = appointment.insurance_type === "cnam_remboursement";

  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    amount: appointment.fee.toFixed(3),
    method: "cash",
    is_cnam: isCnamFamille,
    cnam_amount: "0.000",
    notes: "",
  });

  // Fetch settings → pré-remplir part CNAM uniquement pour cnam_famille
  useEffect(() => {
    if (!isCnamFamille) return;
    invoke<CabinetSettings>("get_cabinet_settings")
      .then((s) => {
        const isSpecialist = !!s.doctor_specialty &&
          !s.doctor_specialty.toLowerCase().includes("général");
        const cnamFee = isSpecialist ? s.cnam_specialiste_fee : s.cnam_generaliste_fee;
        const cnamTicket = isSpecialist ? s.cnam_ticket_specialiste : s.cnam_ticket_generaliste;
        setForm((f) => ({
          ...f,
          // amount = honoraire réel du médecin (consultation_fee, ex: 70 DT)
          // cnam_amount = part fixe CNAM (tarif conventionnel - ticket, ex: 31.5 DT)
          // patient paie = ticket + dépassement (ex: 13.5 + 25 = 38.5 DT)
          amount: s.consultation_fee.toFixed(3),
          cnam_amount: (cnamFee - cnamTicket).toFixed(3),
        }));
      })
      .catch((err) => { console.error(err); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const collect = async (status: "paid" | "pending") => {
    setSaving(true);
    try {
      await invoke("create_payment", {
        data: {
          patient_id: appointment.patient_id,
          appointment_id: appointment.id,
          amount: parseFloat(form.amount),
          method: form.method,
          status,
          is_cnam: form.is_cnam,
          cnam_amount: form.is_cnam ? parseFloat(form.cnam_amount) : 0,
          notes: form.notes || null,
        },
      });
      toast.success(status === "paid" ? "Paiement encaissé." : "Paiement différé.");
      onDone();
    } catch (err) {
      toast.error(String(err));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" />
      <div className="relative bg-background rounded-lg border border-border shadow-xl w-full max-w-sm mx-4">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div>
            <h2 className="font-semibold">Encaissement</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {appointment.patient_name} — {formatTime(appointment.start_time)}
            </p>
          </div>
          <button onClick={onClose} type="button"><X className="w-4 h-4 text-muted-foreground" /></button>
        </div>

        <div className="p-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Montant (TND) *</label>
              <input
                type="number"
                step="0.001"
                className={inputClass}
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Méthode</label>
              <select
                className={inputClass}
                value={form.method}
                onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))}
              >
                <option value="cash">Espèces</option>
                <option value="card">Carte</option>
                <option value="check">Chèque</option>
                <option value="transfer">Virement</option>
              </select>
            </div>
          </div>

          {isCnamFamille && (
            <>
              <div className="flex items-center gap-2 p-2 bg-blue-50 dark:bg-blue-950/30 rounded border border-blue-200 dark:border-blue-800">
                <input
                  type="checkbox"
                  id="pay_is_cnam"
                  checked={form.is_cnam}
                  readOnly
                  className="rounded cursor-default"
                />
                <label htmlFor="pay_is_cnam" className="text-sm font-medium text-blue-700 dark:text-blue-300">
                  Tiers-payant CNAM (régime médecin-famille)
                </label>
              </div>
              <div className="space-y-2">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Part CNAM (TND)</label>
                  <input
                    type="number"
                    step="0.001"
                    className={inputClass}
                    value={form.cnam_amount}
                    onChange={(e) => setForm((f) => ({ ...f, cnam_amount: e.target.value }))}
                  />
                </div>
                {form.amount && form.cnam_amount && (
                  <p className="text-xs text-muted-foreground bg-muted/50 px-2 py-1 rounded">
                    Patient paie : <strong>{(parseFloat(form.amount) - parseFloat(form.cnam_amount)).toFixed(3)} TND</strong> (ticket modérateur + dépassement d'honoraires)
                  </p>
                )}
              </div>
            </>
          )}

          {isCnamRemboursement && (
            <p className="text-xs bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 px-2 py-1.5 rounded">
              Régime remboursement — le patient paie la totalité au cabinet, puis se fait rembourser directement par la CNAM.
            </p>
          )}

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Notes</label>
            <input
              className={inputClass}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Optionnel"
            />
          </div>
        </div>

        <div className="px-4 pb-4 flex gap-2">
          <button
            type="button"
            onClick={() => collect("pending")}
            disabled={saving}
            className="flex-1 px-3 py-2 text-sm border border-border rounded-md hover:bg-muted disabled:opacity-50"
          >
            Différer
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-3 py-2 text-sm border border-border rounded-md hover:bg-muted disabled:opacity-50"
          >
            Ignorer
          </button>
          <button
            type="button"
            onClick={() => collect("paid")}
            disabled={saving || !form.amount}
            className="flex-1 px-3 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50 font-medium"
          >
            {saving ? "..." : "Encaisser"}
          </button>
        </div>
      </div>
    </div>
  );
}
