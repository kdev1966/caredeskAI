import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useAuth } from "@/contexts/AuthContext";
import { formatDate } from "@/lib/format";
import type { User } from "@/types/user";
import type { DoctorSchedule, DoctorAbsence } from "@/types/appointment";
import { Plus, Trash2 } from "lucide-react";

const DAY_NAMES = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

const inputClass =
  "w-full px-3 py-1.5 border border-border rounded-md bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary";

// ─── Schedule management ──────────────────────────────────────────────────────

export function ScheduleTab() {
  const { token } = useAuth();
  const [doctors, setDoctors] = useState<User[]>([]);
  const [selectedDoctor, setSelectedDoctor] = useState<number | null>(null);
  const [schedule, setSchedule] = useState<DoctorSchedule[]>([]);
  const [absences, setAbsences] = useState<DoctorAbsence[]>([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [newAbsence, setNewAbsence] = useState({ date_from: "", date_to: "", reason: "" });

  useEffect(() => {
    invoke<User[]>("list_users")
      .then((users) => {
        const docs = users.filter((u) => u.role === "doctor" && u.is_active);
        setDoctors(docs);
        if (docs.length === 1) setSelectedDoctor(docs[0].id);
      })
      .catch((err) => console.error(err));
  }, []);

  const loadSchedule = useCallback(async () => {
    if (!selectedDoctor) return;
    try {
      const [sched, abs] = await Promise.all([
        invoke<DoctorSchedule[]>("get_doctor_schedule", { doctorId: selectedDoctor }),
        invoke<DoctorAbsence[]>("list_doctor_absences", { doctorId: selectedDoctor }),
      ]);
      setSchedule(sched);
      setAbsences(abs);
    } catch (err) {
      console.error(err);
    }
  }, [selectedDoctor]);

  useEffect(() => { loadSchedule(); }, [loadSchedule]);

  // Build a local editable schedule (7 days)
  const editableSchedule = DAY_NAMES.map((_, i) => {
    const existing = schedule.find((s) => s.day_of_week === i);
    return {
      day_of_week: i,
      start_time: existing?.start_time ?? "08:00",
      end_time: existing?.end_time ?? "12:00",
      is_working: existing?.is_working ?? (i < 5),
      is_afternoon: existing?.is_afternoon ?? false,
      start_time2: existing?.start_time2 ?? "14:00",
      end_time2: existing?.end_time2 ?? "18:00",
    };
  });

  const [localSchedule, setLocalSchedule] = useState(editableSchedule);

  useEffect(() => {
    setLocalSchedule(editableSchedule);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule]);

  const updateDay = (dayIndex: number, field: string, value: string | boolean) => {
    setLocalSchedule((prev) =>
      prev.map((d) => (d.day_of_week === dayIndex ? { ...d, [field]: value } : d))
    );
  };

  const flash = (text: string, error = false) => {
    setMsg({ text, error });
    setTimeout(() => setMsg(null), 3000);
  };

  const saveSchedule = async () => {
    if (!selectedDoctor || !token) return;
    setSaving(true);
    try {
      await invoke("save_doctor_schedule", {
        token,
        doctorId: selectedDoctor,
        schedule: localSchedule.map((d) => ({
          day_of_week: d.day_of_week,
          start_time: d.start_time,
          end_time: d.end_time,
          is_working: d.is_working,
          is_afternoon: d.is_afternoon,
          start_time2: d.is_afternoon ? d.start_time2 : null,
          end_time2: d.is_afternoon ? d.end_time2 : null,
        })),
      });
      flash("Plages horaires enregistrées.");
      loadSchedule();
    } catch (err) {
      flash(String(err), true);
    } finally {
      setSaving(false);
    }
  };

  const addAbsence = async () => {
    if (!selectedDoctor || !token || !newAbsence.date_from || !newAbsence.date_to) return;
    try {
      await invoke("create_doctor_absence", {
        token,
        doctorId: selectedDoctor,
        dateFrom: newAbsence.date_from,
        dateTo: newAbsence.date_to,
        reason: newAbsence.reason || null,
      });
      flash("Absence ajoutée.");
      setNewAbsence({ date_from: "", date_to: "", reason: "" });
      loadSchedule();
    } catch (err) {
      flash(String(err), true);
    }
  };

  const deleteAbsence = async (id: number) => {
    if (!token) return;
    try {
      await invoke("delete_doctor_absence", { token, id });
      flash("Absence supprimée.");
      loadSchedule();
    } catch (err) {
      flash(String(err), true);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      {msg && (
        <div className={`px-3 py-2 rounded-md text-sm ${msg.error ? "bg-red-50 text-destructive border border-red-200" : "bg-green-50 text-green-800 border border-green-200"}`}>
          {msg.text}
        </div>
      )}

      {/* Doctor selector */}
      {doctors.length > 1 && (
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">Médecin</label>
          <select
            className={inputClass + " max-w-xs"}
            value={selectedDoctor ?? ""}
            onChange={(e) => setSelectedDoctor(Number(e.target.value))}
          >
            <option value="">— Sélectionner —</option>
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>Dr. {d.full_name}</option>
            ))}
          </select>
        </div>
      )}

      {selectedDoctor && (
        <>
          {/* Weekly schedule */}
          <div className="bg-background border border-border rounded-lg p-5">
            <h3 className="font-semibold text-sm mb-4">Plages horaires hebdomadaires</h3>
            <div className="space-y-3">
              {localSchedule.map((day) => (
                <div key={day.day_of_week} className="flex gap-3">
                  {/* Day name + working toggle */}
                  <label className="flex items-start gap-2 w-28 shrink-0 pt-1.5">
                    <input
                      type="checkbox"
                      checked={day.is_working}
                      onChange={(e) => updateDay(day.day_of_week, "is_working", e.target.checked)}
                      className="rounded mt-0.5"
                    />
                    <span className={`text-sm ${day.is_working ? "font-medium" : "text-muted-foreground"}`}>
                      {DAY_NAMES[day.day_of_week]}
                    </span>
                  </label>

                  {day.is_working ? (
                    <div className="flex-1 space-y-1.5">
                      {/* Morning session */}
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground w-14 shrink-0">Matin</span>
                        <input
                          type="time"
                          value={day.start_time}
                          onChange={(e) => updateDay(day.day_of_week, "start_time", e.target.value)}
                          className="border border-border rounded-md px-2 py-1 text-sm bg-background"
                        />
                        <span className="text-muted-foreground text-xs">à</span>
                        <input
                          type="time"
                          value={day.end_time}
                          onChange={(e) => updateDay(day.day_of_week, "end_time", e.target.value)}
                          className="border border-border rounded-md px-2 py-1 text-sm bg-background"
                        />
                      </div>

                      {/* Afternoon session toggle + inputs */}
                      {day.is_afternoon ? (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground w-14 shrink-0">Après-midi</span>
                          <input
                            type="time"
                            value={day.start_time2 ?? "14:00"}
                            onChange={(e) => updateDay(day.day_of_week, "start_time2", e.target.value)}
                            className="border border-border rounded-md px-2 py-1 text-sm bg-background"
                          />
                          <span className="text-muted-foreground text-xs">à</span>
                          <input
                            type="time"
                            value={day.end_time2 ?? "18:00"}
                            onChange={(e) => updateDay(day.day_of_week, "end_time2", e.target.value)}
                            className="border border-border rounded-md px-2 py-1 text-sm bg-background"
                          />
                          <button
                            onClick={() => updateDay(day.day_of_week, "is_afternoon", false)}
                            className="text-xs text-muted-foreground hover:text-destructive ml-1"
                            title="Supprimer la séance après-midi"
                          >
                            ✕
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => updateDay(day.day_of_week, "is_afternoon", true)}
                          className="text-xs text-primary hover:underline"
                        >
                          + Ajouter séance après-midi
                        </button>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground italic pt-1.5">Jour de repos</span>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-4 pt-3 border-t border-border flex justify-end">
              <button
                onClick={saveSchedule}
                disabled={saving}
                className="px-4 py-1.5 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
              >
                {saving ? "..." : "Enregistrer les horaires"}
              </button>
            </div>
          </div>

          {/* Absences */}
          <div className="bg-background border border-border rounded-lg p-5">
            <h3 className="font-semibold text-sm mb-4">Absences / Congés</h3>

            {absences.length > 0 && (
              <div className="space-y-2 mb-4">
                {absences.map((a) => (
                  <div key={a.id} className="flex items-center gap-3 px-3 py-2 bg-muted/50 rounded-md">
                    <span className="text-sm font-medium">
                      {formatDate(a.date_from)} → {formatDate(a.date_to)}
                    </span>
                    {a.reason && <span className="text-xs text-muted-foreground">({a.reason})</span>}
                    <button
                      onClick={() => deleteAbsence(a.id)}
                      className="ml-auto p-1 text-muted-foreground hover:text-destructive"
                      title="Supprimer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-end gap-3">
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Du</label>
                <input
                  type="date"
                  value={newAbsence.date_from}
                  onChange={(e) => setNewAbsence((f) => ({ ...f, date_from: e.target.value }))}
                  className="border border-border rounded-md px-2 py-1 text-sm bg-background"
                />
              </div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Au</label>
                <input
                  type="date"
                  value={newAbsence.date_to}
                  onChange={(e) => setNewAbsence((f) => ({ ...f, date_to: e.target.value }))}
                  className="border border-border rounded-md px-2 py-1 text-sm bg-background"
                />
              </div>
              <div className="flex-1">
                <label className="block text-xs text-muted-foreground mb-1">Motif</label>
                <input
                  value={newAbsence.reason}
                  onChange={(e) => setNewAbsence((f) => ({ ...f, reason: e.target.value }))}
                  placeholder="Congé, formation..."
                  className={inputClass}
                />
              </div>
              <button
                onClick={addAbsence}
                disabled={!newAbsence.date_from || !newAbsence.date_to}
                className="flex items-center gap-1 px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Ajouter
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Appointment reasons management ───────────────────────────────────────────

export function ReasonsTab() {
  const { token } = useAuth();
  const [reasons, setReasons] = useState<{ id: number; label: string; sort_order: number }[]>([]);
  const [newLabel, setNewLabel] = useState("");
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await invoke<{ id: number; label: string; sort_order: number }[]>("list_appointment_reasons");
      setReasons(data);
    } catch (err) {
      console.error(err);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const flash = (text: string, error = false) => {
    setMsg({ text, error });
    setTimeout(() => setMsg(null), 3000);
  };

  const save = async (updated: { id: number; label: string; sort_order: number }[]) => {
    if (!token) return;
    try {
      await invoke("save_appointment_reasons", {
        token,
        reasons: updated.map((r) => ({ label: r.label, sort_order: r.sort_order })),
      });
      flash("Motifs enregistrés.");
      load();
    } catch (err) {
      flash(String(err), true);
    }
  };

  const addReason = () => {
    if (!newLabel.trim()) return;
    const maxOrder = reasons.length > 0 ? Math.max(...reasons.map((r) => r.sort_order)) : 0;
    const updated = [...reasons, { id: 0, label: newLabel.trim(), sort_order: maxOrder + 1 }];
    setNewLabel("");
    save(updated);
  };

  const removeReason = (index: number) => {
    const updated = reasons.filter((_, i) => i !== index);
    save(updated);
  };

  const moveReason = (index: number, dir: -1 | 1) => {
    const arr = [...reasons];
    const target = index + dir;
    if (target < 0 || target >= arr.length) return;
    [arr[index], arr[target]] = [arr[target], arr[index]];
    const updated = arr.map((r, i) => ({ ...r, sort_order: i + 1 }));
    save(updated);
  };

  return (
    <div className="max-w-lg space-y-4">
      {msg && (
        <div className={`px-3 py-2 rounded-md text-sm ${msg.error ? "bg-red-50 text-destructive border border-red-200" : "bg-green-50 text-green-800 border border-green-200"}`}>
          {msg.text}
        </div>
      )}

      <div className="bg-background border border-border rounded-lg p-5">
        <h3 className="font-semibold text-sm mb-4">Motifs de consultation</h3>
        <p className="text-xs text-muted-foreground mb-4">
          Ces motifs apparaissent comme suggestions lors de la prise de rendez-vous. La secrétaire peut aussi saisir un motif libre.
        </p>

        <div className="space-y-1 mb-4">
          {reasons.map((r, i) => (
            <div key={r.id || i} className="flex items-center gap-2 px-3 py-2 bg-muted/50 rounded-md">
              <span className="flex-1 text-sm">{r.label}</span>
              <button
                onClick={() => moveReason(i, -1)}
                disabled={i === 0}
                className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-30 px-1"
              >
                ▲
              </button>
              <button
                onClick={() => moveReason(i, 1)}
                disabled={i === reasons.length - 1}
                className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-30 px-1"
              >
                ▼
              </button>
              <button
                onClick={() => removeReason(i)}
                className="p-1 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {reasons.length === 0 && (
            <p className="text-sm text-muted-foreground py-2 text-center">Aucun motif configuré</p>
          )}
        </div>

        <div className="flex gap-2">
          <input
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Nouveau motif..."
            className={inputClass}
            onKeyDown={(e) => e.key === "Enter" && addReason()}
          />
          <button
            onClick={addReason}
            disabled={!newLabel.trim()}
            className="flex items-center gap-1 px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Ajouter
          </button>
        </div>
      </div>
    </div>
  );
}
