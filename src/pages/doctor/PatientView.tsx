import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { CodeSuggestions } from "@/components/CodeSuggestions";
import { useNetwork } from "@/contexts/NetworkContext";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatDate, formatTime, toISODate } from "@/lib/format";
import type { PatientWithDetails } from "@/types/patient";
import type { Consultation, CreateConsultation, PrescriptionTemplate } from "@/types/consultation";
import type { Document } from "@/types/document";
import type { Appointment } from "@/types/appointment";
import type { PaginatedResponse } from "@/types/patient";
import { ArrowLeft, Plus, X, FileText, Printer, Clock, Stethoscope, Calendar, Info } from "lucide-react";
import { IS_PRO } from "@/lib/edition";
import { formatTND } from "@/lib/format";
import type { CabinetSettings } from "@/types/cabinet";
import { MedicationDetailModal } from "@/components/MedicationDetailModal";

type Tab = "info" | "consultations" | "documents" | "appointments";

const TYPE_LABELS: Record<string, string> = {
  consultation: "Consultation",
  control: "Contrôle",
  follow_up: "Suivi",
  emergency: "Urgence",
};

interface MedicationLine {
  name: string;
  dosage: string;
  route: string;
  duration: string;
  medicationId?: number;
}

const EMPTY_MED: MedicationLine = { name: "", dosage: "", route: "", duration: "" };

interface MedicationSuggestion {
  id: number;
  nom: string;
  dci: string | null;
  dosage: string | null;
  forme: string | null;
  is_generique: boolean;
  veic: string | null;
}

function serializeMedications(meds: MedicationLine[]): string {
  return meds
    .filter((m) => m.name.trim())
    .map((m) => {
      const parts: string[] = [m.name];
      if (m.dosage) parts.push(m.dosage);
      if (m.route) parts.push(m.route);
      if (m.duration) parts.push(m.duration);
      return `• ${parts.join(" — ")}`;
    })
    .join("\n");
}

// ── Age helper ──────────────────────────────────────────────────────────────
function calcAge(birthDate: string | null): string {
  if (!birthDate) return "—";
  const birth = new Date(birthDate);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  if (
    today.getMonth() < birth.getMonth() ||
    (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate())
  ) {
    age--;
  }
  return `${age} ans`;
}

const SEVERITY_BADGE: Record<string, string> = {
  low: "bg-yellow-100 text-yellow-800",
  medium: "bg-orange-100 text-orange-800",
  high: "bg-red-100 text-red-800",
};

const inputClass =
  "w-full px-3 py-1.5 border border-border rounded-md bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50";

// ── Autocomplete médicaments ──────────────────────────────────────────────────
function MedNameInput({
  value,
  onChange,
  onSelect,
  inputClass: cls,
}: {
  value: string;
  onChange: (v: string) => void;
  onSelect: (s: MedicationSuggestion) => void;
  inputClass: string;
}) {
  const [suggestions, setSuggestions] = useState<MedicationSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const search = useCallback((q: string) => {
    if (!IS_PRO || q.trim().length < 2) { setSuggestions([]); setOpen(false); return; }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await invoke<MedicationSuggestion[]>("search_medications", { query: q });
        setSuggestions(res);
        setOpen(res.length > 0);
      } catch {
        setSuggestions([]);
      }
    }, 200);
  }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  return (
    <div ref={wrapRef} className="relative">
      <input
        type="text"
        className={cls}
        placeholder="Nom du médicament (ex: Amoxicilline 500mg)"
        value={value}
        onChange={(e) => { onChange(e.target.value); search(e.target.value); }}
        onFocus={() => { if (suggestions.length > 0) setOpen(true); }}
        autoComplete="off"
      />
      {open && suggestions.length > 0 && (
        <ul className="absolute z-50 left-0 top-full mt-1 min-w-[380px] bg-background border border-border rounded-md shadow-lg max-h-56 overflow-y-auto text-sm">
          {suggestions.map((s) => (
            <li
              key={s.id}
              className="px-3 py-2 hover:bg-muted cursor-pointer border-b border-border last:border-0"
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(s);
                setOpen(false);
                setSuggestions([]);
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium truncate">{s.nom}</span>
                {s.is_generique && (
                  <span className="shrink-0 bg-blue-100 text-blue-700 rounded px-1 text-xs">G</span>
                )}
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                {s.dosage && (
                  <span className="text-xs font-semibold text-primary">{s.dosage}</span>
                )}
                {s.forme && (
                  <span className="text-xs text-muted-foreground">{s.forme}</span>
                )}
                {s.dci && (
                  <span className="text-xs text-muted-foreground italic ml-auto">{s.dci}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
export default function PatientView() {
  const { patientId } = useParams<{ patientId: string }>();
  const { user, token } = useAuth();
  const { isClientMode, apiFetch } = useNetwork();
  const navigate = useNavigate();

  const [details, setDetails] = useState<PatientWithDetails | null>(null);
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [todayApt, setTodayApt] = useState<Appointment | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loadingApts, setLoadingApts] = useState(false);
  const [tab, setTab] = useState<Tab>("info");
  const [loading, setLoading] = useState(true);

  // New consultation form state
  const [showForm, setShowForm] = useState(false);
  const [savedConsultation, setSavedConsultation] = useState<Consultation | null>(null);
  const [templates, setTemplates] = useState<PrescriptionTemplate[]>([]);
  // Code de nomenclature retenu par le medecin. Hors du formulaire principal : il n'est
  // pas saisi, il est choisi parmi des propositions — et peut rester nul.
  const [codeDiagnostic, setCodeDiagnostic] = useState<string | null>(null);
  const [form, setForm] = useState({
    diagnosis: "",
    notes: "",
    blood_pressure: "",
    weight: "",
    temperature: "",
    heart_rate: "",
  });
  const [medications, setMedications] = useState<MedicationLine[]>([{ ...EMPTY_MED }]);
  const [formLoading, setFormLoading] = useState(false);
  const [cabinetSettings, setCabinetSettings] = useState<CabinetSettings | null>(null);
  const [vidalId, setVidalId] = useState<number | null>(null);

  const id = Number(patientId);

  const load = useCallback(async () => {
    if (!id || !user) return;
    setLoading(true);
    try {
      if (isClientMode) {
        const [det, cons, docs, apts] = await Promise.all([
          apiFetch(`/api/patients/${id}`, token) as Promise<PatientWithDetails>,
          apiFetch(
            `/api/consultations/patient/${id}?page=1&per_page=50`,
            token
          ) as Promise<PaginatedResponse<Consultation>>,
          apiFetch(`/api/documents/patient/${id}`, token) as Promise<Document[]>,
          apiFetch(
            `/api/appointments?patient_id=${id}&date_from=${toISODate(new Date())}&date_to=${toISODate(new Date())}&page=1&per_page=10`,
            token
          ) as Promise<PaginatedResponse<Appointment>>,
        ]);
        setDetails(det);
        setConsultations(cons.data);
        setDocuments(docs);
        setTodayApt(apts.data.find((a: Appointment) => a.status !== "cancelled") ?? null);
      } else {
        const [det, cons, docs, apts] = await Promise.all([
          invoke<PatientWithDetails>("get_patient", { id }),
          invoke<PaginatedResponse<Consultation>>("get_patient_consultations", {
            patientId: id, page: 1, perPage: 50,
          }),
          invoke<Document[]>("list_patient_documents", { patientId: id }),
          invoke<PaginatedResponse<Appointment>>("list_appointments", {
            filters: {
              patient_id: id,
              date_from: toISODate(new Date()),
              date_to: toISODate(new Date()),
              page: 1, per_page: 10,
            },
          }),
        ]);
        setDetails(det);
        setConsultations(cons.data);
        setDocuments(docs);
        setTodayApt(apts.data.find((a) => a.status !== "cancelled") ?? null);
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  }, [id, user, token, isClientMode, apiFetch]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (isClientMode) {
      (apiFetch("/api/cabinet_settings", token) as Promise<CabinetSettings>)
        .then(setCabinetSettings).catch(console.error);
    } else {
      invoke<CabinetSettings>("get_cabinet_settings")
        .then(setCabinetSettings).catch(console.error);
    }
  }, [isClientMode, apiFetch, token]);

  // Load prescription templates when form opens
  useEffect(() => {
    if (!showForm || !user) return;
    if (isClientMode) {
      (apiFetch(`/api/prescription_templates?doctor_id=${user.id}`, token) as Promise<PrescriptionTemplate[]>)
        .then(setTemplates)
        .catch((err) => { console.error(err); });
    } else {
      invoke<PrescriptionTemplate[]>("list_prescription_templates", { doctorId: user.id })
        .then(setTemplates)
        .catch((err) => { console.error(err); });
    }
  }, [showForm, user, token, isClientMode, apiFetch]);

  // Lazy load appointments when tab becomes active
  useEffect(() => {
    if (tab !== "appointments" || !id || !user) return;
    setLoadingApts(true);
    (isClientMode
      ? (apiFetch(
          `/api/appointments?patient_id=${id}&page=1&per_page=50`,
          token
        ) as Promise<PaginatedResponse<Appointment>>)
      : invoke<PaginatedResponse<Appointment>>("list_appointments", {
          filters: { patient_id: id, page: 1, per_page: 50 },
        })
    )
      .then((r) => setAppointments(r.data))
      .catch((err) => { console.error(err); })
      .finally(() => setLoadingApts(false));
  }, [tab, id, user, token, isClientMode, apiFetch]);

  const handleSubmitConsultation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (todayApt?.status === "no_show") return;
    setFormLoading(true);
    try {
      const prescription = serializeMedications(medications) || undefined;
      const data: CreateConsultation = {
        patient_id: id,
        doctor_id: user.id,
        appointment_id: todayApt?.id ?? undefined,
        diagnosis: form.diagnosis || undefined,
        code_diagnostic: codeDiagnostic ?? undefined,
        prescription,
        notes: form.notes || undefined,
        blood_pressure: form.blood_pressure || undefined,
        weight: form.weight ? parseFloat(form.weight) : undefined,
        temperature: form.temperature ? parseFloat(form.temperature) : undefined,
        heart_rate: form.heart_rate ? parseInt(form.heart_rate, 10) : undefined,
      };
      const created: Consultation = isClientMode
        ? await apiFetch("/api/consultations", token, {
            method: "POST",
            body: JSON.stringify(data),
          })
        : await invoke("create_consultation", { data });
      setSavedConsultation(created);
      setConsultations((prev) => [created, ...prev]);
      setShowForm(false);
      setForm({ diagnosis: "", notes: "", blood_pressure: "", weight: "", temperature: "", heart_rate: "" });
      setCodeDiagnostic(null);
      setMedications([{ ...EMPTY_MED }]);
      toast.success("Consultation enregistrée.");
      load();
    } catch (err) {
      toast.error(String(err));
    } finally {
      setFormLoading(false);
    }
  };

  const handleGeneratePdf = async () => {
    if (!savedConsultation || !user) return;
    if (isClientMode) {
      toast.error("Génération PDF disponible uniquement en mode local.");
      return;
    }
    try {
      const path = await invoke<string>("generate_prescription_pdf", {
        consultationId: savedConsultation.id,
        token,
      });
      toast.success("Ordonnance générée.");
      invoke("open_file", { path }).catch(() => {});
      invoke<Document[]>("list_patient_documents", { patientId: id })
        .then(setDocuments)
        .catch((err) => { console.error(err); });
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleCompleteApt = async () => {
    if (!todayApt) return;
    try {
      if (isClientMode) {
        await apiFetch(`/api/appointments/${todayApt.id}/status`, token, {
          method: "PATCH",
          body: JSON.stringify({ status: "completed" }),
        });
      } else {
        await invoke("update_appointment_status", {
          id: todayApt.id,
          status: "completed",
          token,
        });
      }
      toast.success("RDV marqué comme terminé.");
      setTodayApt((prev) => (prev ? { ...prev, status: "completed" } : null));
    } catch (err) {
      toast.error(String(err));
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground text-sm py-20">
        Chargement...
      </div>
    );
  }

  if (!details) {
    return (
      <div className="p-6 text-muted-foreground text-sm">Patient introuvable.</div>
    );
  }

  const { patient, allergies, history } = details;
  const isCnam = patient.insurance_type !== "private";

  return (
    <>
      {/* Ordonnance print — hidden on screen, visible only on print */}
      {savedConsultation && cabinetSettings && (
        <OrdonnancePrintView
          consultation={savedConsultation}
          patient={patient}
          cabinet={cabinetSettings}
        />
      )}

    <div className="p-6 max-w-4xl mx-auto">
      {/* Back button */}
      <button
        onClick={() => navigate(-1)}
        className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-4"
      >
        <ArrowLeft className="w-4 h-4" />
        Retour
      </button>

      {/* Patient header */}
      <div className="bg-background border border-border rounded-lg p-4 mb-4">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <h1 className="text-lg font-bold">
                {patient.last_name.toUpperCase()} {patient.first_name}
              </h1>
              {patient.last_name_ar && (
                <span className="text-sm text-muted-foreground" dir="rtl">
                  {patient.last_name_ar} {patient.first_name_ar}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-3 text-sm text-muted-foreground">
              <span>Réf : <strong className="text-foreground">{patient.ref_number}</strong></span>
              {patient.cin && <span>CIN : {patient.cin}</span>}
              <span>Âge : {calcAge(patient.birth_date)}</span>
              {patient.gender && <span>Genre : {patient.gender === "M" ? "Homme" : "Femme"}</span>}
              {patient.blood_type && <span>Groupe : {patient.blood_type}</span>}
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <StatusBadge status={patient.insurance_type} />
            {isCnam && patient.cnam_number && (
              <span className="text-xs text-muted-foreground">N° CNAM : {patient.cnam_number}</span>
            )}
          </div>
        </div>
      </div>

      {/* Today's appointment banner */}
      {todayApt && (
        <div
          className={`rounded-lg px-4 py-2.5 mb-4 flex items-center justify-between border ${
            todayApt.status === "no_show"
              ? "bg-red-50 border-red-200"
              : "bg-blue-50 border-blue-200"
          }`}
        >
          <div
            className={`flex items-center gap-2 text-sm ${
              todayApt.status === "no_show" ? "text-red-800" : "text-blue-800"
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>
              RDV aujourd'hui : {formatTime(todayApt.start_time)} – {formatTime(todayApt.end_time)}
            </span>
            <StatusBadge status={todayApt.status} />
          </div>
          {todayApt.status === "no_show" ? (
            <span className="text-xs text-red-700 italic">
              Patient absent — la secrétaire doit confirmer la présence pour autoriser la consultation.
            </span>
          ) : (
            !showForm && (
              <button
                onClick={() => setShowForm(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
              >
                <Plus className="w-3.5 h-3.5" />
                Nouvelle Consultation
              </button>
            )
          )}
        </div>
      )}

      {/* No appointment: allow walk-in consultation */}
      {!todayApt && !showForm && (
        <div className="flex justify-end mb-4">
          <button
            onClick={() => setShowForm(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
          >
            <Plus className="w-4 h-4" />
            Nouvelle Consultation
          </button>
        </div>
      )}

      {/* Consultation form */}
      {showForm && (
        <div className="bg-background border border-border rounded-lg p-4 mb-4">
          <h2 className="font-semibold text-sm mb-3 flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-primary" />
            Nouvelle Consultation
          </h2>
          <form onSubmit={handleSubmitConsultation} className="space-y-3">
            {/* Template selector */}
            {templates.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Modèle de prescription
                </label>
                <select
                  className={inputClass}
                  defaultValue=""
                  onChange={(e) => {
                    const t = templates.find((t) => t.id === Number(e.target.value));
                    if (t) {
                      // Parse each non-empty line as a medication name
                      const lines = t.content.split("\n").map((l) => l.trim()).filter(Boolean);
                      setMedications(lines.length > 0
                        ? lines.map((l) => ({ ...EMPTY_MED, name: l.replace(/^[•-]\s*/, "") }))
                        : [{ ...EMPTY_MED }]
                      );
                    }
                  }}
                >
                  <option value="">— Choisir un modèle —</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Vitals */}
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Constantes vitales</label>
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    className={inputClass}
                    placeholder="Tension (120/80)"
                    value={form.blood_pressure}
                    onChange={(e) => setForm((f) => ({ ...f, blood_pressure: e.target.value }))}
                  />
                  <span className="text-xs text-muted-foreground shrink-0">mmHg</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    className={inputClass}
                    placeholder="Poids"
                    value={form.weight}
                    onChange={(e) => setForm((f) => ({ ...f, weight: e.target.value }))}
                  />
                  <span className="text-xs text-muted-foreground shrink-0">kg</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.1"
                    min="30"
                    max="45"
                    className={inputClass}
                    placeholder="Température"
                    value={form.temperature}
                    onChange={(e) => setForm((f) => ({ ...f, temperature: e.target.value }))}
                  />
                  <span className="text-xs text-muted-foreground shrink-0">°C</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="1"
                    min="0"
                    className={inputClass}
                    placeholder="Fréq. cardiaque"
                    value={form.heart_rate}
                    onChange={(e) => setForm((f) => ({ ...f, heart_rate: e.target.value }))}
                  />
                  <span className="text-xs text-muted-foreground shrink-0">bpm</span>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Diagnostic</label>
              <textarea
                rows={2}
                className={inputClass}
                value={form.diagnosis}
                onChange={(e) => setForm((f) => ({ ...f, diagnosis: e.target.value }))}
                placeholder="Diagnostic..."
              />
              {IS_PRO && (
                <CodeSuggestions
                  diagnosis={form.diagnosis}
                  selected={codeDiagnostic}
                  onSelect={setCodeDiagnostic}
                />
              )}
            </div>
            {/* Structured prescription */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Prescription</label>
                <button
                  type="button"
                  onClick={() => setMedications((prev) => [...prev, { ...EMPTY_MED }])}
                  className="flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  <Plus className="w-3 h-3" />
                  Ajouter un médicament
                </button>
              </div>
              <div className="space-y-2">
                {medications.map((med, idx) => (
                  <div key={idx} className="border border-border rounded-md p-2.5 bg-muted/20">
                    <div className="flex items-start gap-2">
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center gap-1.5">
                          <MedNameInput
                            value={med.name}
                            inputClass={inputClass}
                            onChange={(v) => setMedications((prev) =>
                              prev.map((m, i) => i === idx ? { ...m, name: v, medicationId: undefined } : m)
                            )}
                            onSelect={(s) => setMedications((prev) => prev.map((m, i) =>
                              i === idx ? {
                                ...m,
                                name: s.nom + (s.dosage ? ` ${s.dosage}` : ""),
                                dosage: m.dosage || "",
                                route: m.route || (s.forme ?? ""),
                                medicationId: s.id,
                              } : m
                            ))}
                          />
                          {med.medicationId !== undefined && (
                            <button
                              type="button"
                              title="Fiche médicament (Vidal)"
                              onClick={() => setVidalId(med.medicationId!)}
                              className="shrink-0 text-teal-600 hover:text-teal-700"
                            >
                              <Info className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <input
                            type="text"
                            className={inputClass}
                            placeholder="Posologie (ex: 2×/jour)"
                            value={med.dosage}
                            onChange={(e) => setMedications((prev) => prev.map((m, i) => i === idx ? { ...m, dosage: e.target.value } : m))}
                          />
                          <input
                            type="text"
                            list="routes-list"
                            className={inputClass}
                            placeholder="Voie (ex: Per os)"
                            value={med.route}
                            onChange={(e) => setMedications((prev) => prev.map((m, i) => i === idx ? { ...m, route: e.target.value } : m))}
                          />
                          <input
                            type="text"
                            className={inputClass}
                            placeholder="Durée (ex: 7 jours)"
                            value={med.duration}
                            onChange={(e) => setMedications((prev) => prev.map((m, i) => i === idx ? { ...m, duration: e.target.value } : m))}
                          />
                        </div>
                      </div>
                      {medications.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setMedications((prev) => prev.filter((_, i) => i !== idx))}
                          className="mt-0.5 text-muted-foreground hover:text-destructive shrink-0"
                          title="Supprimer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <datalist id="routes-list">
                <option value="Per os" />
                <option value="Sublingual" />
                <option value="IM (intramusculaire)" />
                <option value="IV (intraveineux)" />
                <option value="Topique" />
                <option value="Inhalé" />
                <option value="Suppositoire" />
                <option value="Instillation oculaire" />
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Notes</label>
              <textarea
                rows={2}
                className={inputClass}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Notes internes..."
              />
            </div>

            <div className="flex justify-between items-center pt-2 border-t border-border">
              {/* Save as template */}
              <SaveTemplateButton
                content={serializeMedications(medications)}
                doctorId={user!.id}
                token={token}
                isClientMode={isClientMode}
                apiFetch={apiFetch}
                onSaved={(t) => setTemplates((prev) => [...prev, t])}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-4 py-2 text-sm border border-border rounded-md hover:bg-muted"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={formLoading}
                  className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
                >
                  {formLoading ? "..." : "Enregistrer"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Post-consultation actions */}
      {savedConsultation && (
        <div className="flex gap-2 mb-4">
          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
          >
            <Printer className="w-4 h-4" />
            Imprimer l'ordonnance
          </button>
          {!isClientMode && (
            <button
              onClick={handleGeneratePdf}
              className="flex items-center gap-1.5 px-3 py-2 text-sm border border-border rounded-md hover:bg-muted"
            >
              <FileText className="w-4 h-4 text-primary" />
              Générer PDF
            </button>
          )}
          {todayApt && todayApt.status !== "completed" && (
            <button
              onClick={handleCompleteApt}
              className="px-3 py-2 text-sm bg-green-600 text-white rounded-md hover:bg-green-700"
            >
              Marquer RDV comme terminé
            </button>
          )}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 mb-0 border-b border-border">
        {([
          { key: "info", label: "Informations" },
          { key: "consultations", label: "Consultations" },
          { key: "documents", label: "Documents" },
          ...(IS_PRO ? [{ key: "appointments", label: "Rendez-vous" }] : []),
        ] as { key: Tab; label: string }[]).map(({ key, label }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-4 py-2 text-sm font-medium transition-colors ${
              tab === key
                ? "border-b-2 border-primary text-primary"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="bg-background border border-border border-t-0 rounded-b-lg">
        {tab === "info" && (
          <InfoTab patient={patient} allergies={allergies} history={history} />
        )}
        {tab === "consultations" && (
          <ConsultationsTab consultations={consultations} />
        )}
        {tab === "documents" && (
          <DocumentsTab documents={documents} isClientMode={isClientMode} />
        )}
        {tab === "appointments" && IS_PRO && (
          <AppointmentsTab appointments={appointments} loading={loadingApts} />
        )}
      </div>
    </div>

    <MedicationDetailModal medicationId={vidalId} onClose={() => setVidalId(null)} />
    </>
  );
}

// ── Ordonnance print ────────────────────────────────────────────────────────

function OrdonnancePrintView({
  consultation,
  patient,
  cabinet,
}: {
  consultation: Consultation;
  patient: PatientWithDetails["patient"];
  cabinet: CabinetSettings;
}) {
  const date = new Date(consultation.created_at).toLocaleDateString("fr-FR", {
    day: "2-digit", month: "long", year: "numeric",
  });

  // Parse "• Name — Dosage — Route — Duration" lines
  const meds = (consultation.prescription ?? "")
    .split("\n")
    .map((l) => l.replace(/^•\s*/, "").trim())
    .filter(Boolean)
    .map((l) => l.split(" — "));

  return (
    <>
      <style>{`
        @media print {
          body > * { visibility: hidden !important; }
          #ordonnance-print { visibility: visible !important; display: block !important; position: fixed; inset: 0; background: white; z-index: 99999; padding: 40px 48px; font-family: Arial, sans-serif; color: #000; }
          #ordonnance-print * { visibility: visible !important; }
        }
        @media screen { #ordonnance-print { display: none; } }
      `}</style>

      <div id="ordonnance-print">
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", paddingBottom: 14, marginBottom: 16, borderBottom: "2px solid #000" }}>
          <div>
            {cabinet.doctor_name && <div style={{ fontWeight: 700, fontSize: 16 }}>Dr. {cabinet.doctor_name}</div>}
            {cabinet.doctor_specialty && <div style={{ fontSize: 12, color: "#555", marginTop: 2 }}>{cabinet.doctor_specialty}</div>}
            {cabinet.doctor_order_number && <div style={{ fontSize: 11, color: "#555", marginTop: 2 }}>N° Ordre : {cabinet.doctor_order_number}</div>}
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{cabinet.cabinet_name}</div>
            {cabinet.address && <div style={{ fontSize: 11, color: "#555", marginTop: 2 }}>{cabinet.address}</div>}
            {cabinet.phone && <div style={{ fontSize: 11, color: "#555" }}>Tél : {cabinet.phone}</div>}
            <div style={{ fontSize: 12, marginTop: 6 }}>Tunis, le {date}</div>
          </div>
        </div>

        {/* Patient */}
        <div style={{ marginBottom: 20, padding: "8px 12px", border: "1px solid #ccc", borderRadius: 4 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>
            Patient : {patient.last_name.toUpperCase()} {patient.first_name}
          </div>
          {patient.birth_date && (
            <div style={{ fontSize: 11, color: "#555", marginTop: 2 }}>
              Né(e) le : {new Date(patient.birth_date).toLocaleDateString("fr-FR")}
              {patient.cin ? ` · CIN : ${patient.cin}` : ""}
            </div>
          )}
        </div>

        {/* Title */}
        <div style={{ textAlign: "center", fontWeight: 700, fontSize: 15, letterSpacing: 3, marginBottom: 20, textDecoration: "underline" }}>
          ORDONNANCE
        </div>

        {/* Diagnosis */}
        {consultation.diagnosis && (
          <div style={{ marginBottom: 16, fontSize: 12 }}>
            <strong>Diagnostic :</strong> {consultation.diagnosis}
          </div>
        )}

        {/* Medications */}
        <div style={{ marginBottom: 24 }}>
          {meds.length === 0 ? (
            <p style={{ color: "#999", fontStyle: "italic", fontSize: 12 }}>Aucun médicament prescrit.</p>
          ) : (
            meds.map((parts, i) => (
              <div key={i} style={{ marginBottom: 14, paddingLeft: 10, borderLeft: "3px solid #000" }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{i + 1}. {parts[0]}</div>
                {parts[1] && <div style={{ fontSize: 12, color: "#333", marginTop: 2, paddingLeft: 12 }}>Posologie : {parts[1]}</div>}
                {parts[2] && <div style={{ fontSize: 12, color: "#333", paddingLeft: 12 }}>Voie : {parts[2]}</div>}
                {parts[3] && <div style={{ fontSize: 12, color: "#333", paddingLeft: 12 }}>Durée : {parts[3]}</div>}
              </div>
            ))
          )}
        </div>

        {/* Notes */}
        {consultation.notes && (
          <div style={{ marginBottom: 24, padding: "6px 10px", border: "1px solid #ddd", borderRadius: 4, fontSize: 11 }}>
            <strong>Notes :</strong> {consultation.notes}
          </div>
        )}

        {/* Signature */}
        <div style={{ marginTop: 48, textAlign: "right" }}>
          <div style={{ fontSize: 11, color: "#555", marginBottom: 32 }}>Cachet et signature du médecin :</div>
          {cabinet.doctor_name && <div style={{ fontSize: 12, fontWeight: 600 }}>Dr. {cabinet.doctor_name}</div>}
          {cabinet.doctor_specialty && <div style={{ fontSize: 11, color: "#555" }}>{cabinet.doctor_specialty}</div>}
        </div>
      </div>
    </>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────

function InfoTab({
  patient,
  allergies,
  history,
}: {
  patient: PatientWithDetails["patient"];
  allergies: PatientWithDetails["allergies"];
  history: PatientWithDetails["history"];
}) {
  return (
    <div className="p-4 space-y-4">
      {/* Contact */}
      <section>
        <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
          Coordonnées
        </h3>
        <div className="grid grid-cols-2 gap-2 text-sm">
          {patient.phone && <div><span className="text-muted-foreground">Tél : </span>{patient.phone}</div>}
          {patient.email && <div><span className="text-muted-foreground">Email : </span>{patient.email}</div>}
          {patient.address && <div className="col-span-2"><span className="text-muted-foreground">Adresse : </span>{patient.address}</div>}
          {patient.birth_date && <div><span className="text-muted-foreground">Né(e) le : </span>{formatDate(patient.birth_date)}</div>}
        </div>
      </section>

      {/* Allergies */}
      <section>
        <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
          Allergies ({allergies.length})
        </h3>
        {allergies.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune allergie connue.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {allergies.map((a) => (
              <span
                key={a.id}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
                  SEVERITY_BADGE[a.severity ?? "low"]
                }`}
              >
                {a.allergy}
                {a.severity && ` (${a.severity})`}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Medical history */}
      <section>
        <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
          Antécédents médicaux ({history.length})
        </h3>
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun antécédent enregistré.</p>
        ) : (
          <div className="space-y-2">
            {history.map((h) => (
              <div key={h.id} className="border border-border rounded-md px-3 py-2">
                <div className="flex items-start justify-between">
                  <span className="text-sm font-medium">{h.condition}</span>
                  {h.diagnosed_date && (
                    <span className="text-xs text-muted-foreground">{formatDate(h.diagnosed_date)}</span>
                  )}
                </div>
                {h.notes && <p className="text-xs text-muted-foreground mt-0.5">{h.notes}</p>}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function ConsultationsTab({ consultations }: { consultations: Consultation[] }) {
  return (
    <div className="p-4">
      {consultations.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4 text-center">Aucune consultation enregistrée.</p>
      ) : (
        <div className="space-y-3">
          {consultations.map((c) => (
            <div key={c.id} className="border border-border rounded-md p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {formatDate(c.created_at.split("T")[0])}
                </span>
                <span className="text-xs text-muted-foreground">#{c.id}</span>
              </div>

              {/* Vitals badges */}
              {(c.blood_pressure || c.weight != null || c.temperature != null || c.heart_rate != null) && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {c.blood_pressure && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-rose-50 text-rose-700 border border-rose-200">
                      TA {c.blood_pressure}
                    </span>
                  )}
                  {c.weight != null && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-blue-50 text-blue-700 border border-blue-200">
                      {c.weight} kg
                    </span>
                  )}
                  {c.temperature != null && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-amber-50 text-amber-700 border border-amber-200">
                      {c.temperature} °C
                    </span>
                  )}
                  {c.heart_rate != null && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-purple-50 text-purple-700 border border-purple-200">
                      {c.heart_rate} bpm
                    </span>
                  )}
                </div>
              )}

              {c.diagnosis && (
                <div className="mb-1">
                  <span className="text-xs font-semibold text-muted-foreground">Diagnostic : </span>
                  <span className="text-sm">{c.diagnosis}</span>
                </div>
              )}
              {c.prescription && (
                <div className="mb-1">
                  <span className="text-xs font-semibold text-muted-foreground">Prescription : </span>
                  <pre className="text-xs text-muted-foreground whitespace-pre-wrap font-sans mt-0.5 pl-2 border-l-2 border-border">
                    {c.prescription}
                  </pre>
                </div>
              )}
              {c.notes && (
                <div>
                  <span className="text-xs font-semibold text-muted-foreground">Notes : </span>
                  <span className="text-xs text-muted-foreground">{c.notes}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AppointmentsTab({
  appointments,
  loading,
}: {
  appointments: Appointment[];
  loading: boolean;
}) {
  if (loading) {
    return <p className="text-sm text-muted-foreground py-8 text-center">Chargement...</p>;
  }
  if (appointments.length === 0) {
    return (
      <div className="p-4 text-center">
        <Calendar className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
        <p className="text-sm text-muted-foreground">Aucun rendez-vous enregistré.</p>
      </div>
    );
  }
  return (
    <div className="p-4 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-muted-foreground text-xs border-b border-border">
            <th className="text-left pb-2">Date</th>
            <th className="text-left pb-2">Heure</th>
            <th className="text-left pb-2">Type</th>
            <th className="text-left pb-2">Statut</th>
            <th className="text-right pb-2">Honoraires</th>
          </tr>
        </thead>
        <tbody>
          {appointments.map((a) => (
            <tr key={a.id} className="border-b border-border last:border-0 hover:bg-muted/30">
              <td className="py-2 pr-4">{formatDate(a.date)}</td>
              <td className="py-2 pr-4">{formatTime(a.start_time)}</td>
              <td className="py-2 pr-4">{TYPE_LABELS[a.type] ?? a.type}</td>
              <td className="py-2 pr-4"><StatusBadge status={a.status} /></td>
              <td className="py-2 text-right">{a.fee > 0 ? formatTND(a.fee) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DocumentsTab({ documents, isClientMode }: { documents: Document[]; isClientMode: boolean }) {
  const DOC_LABELS: Record<string, string> = {
    prescription: "Ordonnance",
    certificate: "Certificat",
    lab_result: "Résultat labo",
    report: "Rapport",
    other: "Autre",
  };

  const openFile = (path: string) => {
    invoke("open_file", { path }).catch(() => {
      toast.error("Impossible d'ouvrir le fichier.");
    });
  };

  return (
    <div className="p-4">
      {documents.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4 text-center">Aucun document.</p>
      ) : (
        <div className="space-y-2">
          {documents.map((d) => (
            <div
              key={d.id}
              className="flex items-center justify-between border border-border rounded-md px-3 py-2 hover:bg-muted/30"
            >
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-primary shrink-0" />
                <div>
                  <p className="text-sm font-medium">{d.file_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {DOC_LABELS[d.type] ?? d.type} · {formatDate(d.created_at.split("T")[0])}
                  </p>
                </div>
              </div>
              {!isClientMode && (
                <button
                  onClick={() => openFile(d.file_path)}
                  className="text-xs text-primary hover:underline shrink-0 ml-2"
                >
                  Ouvrir
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Save Template Button ──────────────────────────────────────────────────

function SaveTemplateButton({
  content,
  doctorId,
  token,
  isClientMode,
  apiFetch,
  onSaved,
}: {
  content: string;
  doctorId: number;
  token: string | null;
  isClientMode: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  apiFetch: (path: string, token?: string | null, options?: RequestInit) => Promise<any>;
  onSaved: (t: PrescriptionTemplate) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  if (!content.trim()) return null;

  const save = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const data = { name: name.trim(), content, doctor_id: doctorId };
      const t: PrescriptionTemplate = isClientMode
        ? await apiFetch("/api/prescription_templates", token, {
            method: "POST",
            body: JSON.stringify(data),
          })
        : await invoke("save_prescription_template", { data });
      onSaved(t);
      setOpen(false);
      setName("");
      toast.success("Modèle sauvegardé.");
    } catch (err) {
      toast.error(String(err));
    } finally {
      setSaving(false);
    }
  };

  return open ? (
    <div className="flex items-center gap-2">
      <input
        className="px-2 py-1 text-xs border border-border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-primary"
        placeholder="Nom du modèle..."
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && save()}
        autoFocus
      />
      <button
        type="button"
        onClick={save}
        disabled={saving || !name.trim()}
        className="text-xs text-primary hover:underline disabled:opacity-50"
      >
        Sauvegarder
      </button>
      <button type="button" onClick={() => setOpen(false)} className="text-xs text-muted-foreground hover:text-foreground">
        Annuler
      </button>
    </div>
  ) : (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="text-xs text-muted-foreground hover:text-primary"
    >
      + Sauvegarder comme modèle
    </button>
  );
}
