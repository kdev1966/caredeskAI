import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useNetwork } from "@/contexts/NetworkContext";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatDate, formatTime, toISODate } from "@/lib/format";
import type { PatientWithDetails } from "@/types/patient";
import type { Consultation, CreateConsultation, PrescriptionTemplate } from "@/types/consultation";
import type { Document } from "@/types/document";
import type { Appointment } from "@/types/appointment";
import type { PaginatedResponse } from "@/types/patient";
import { ArrowLeft, Plus, FileText, Clock, Stethoscope } from "lucide-react";

type Tab = "info" | "consultations" | "documents";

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
  const [tab, setTab] = useState<Tab>("info");
  const [loading, setLoading] = useState(true);

  // New consultation form state
  const [showForm, setShowForm] = useState(false);
  const [savedConsultation, setSavedConsultation] = useState<Consultation | null>(null);
  const [templates, setTemplates] = useState<PrescriptionTemplate[]>([]);
  const [form, setForm] = useState({ diagnosis: "", prescription: "", notes: "" });
  const [formLoading, setFormLoading] = useState(false);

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

  const handleSubmitConsultation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (todayApt?.status === "no_show") return;
    setFormLoading(true);
    try {
      const data: CreateConsultation = {
        patient_id: id,
        doctor_id: user.id,
        appointment_id: todayApt?.id ?? undefined,
        diagnosis: form.diagnosis || undefined,
        prescription: form.prescription || undefined,
        notes: form.notes || undefined,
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
      setForm({ diagnosis: "", prescription: "", notes: "" });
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
        userId: user.id,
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
          userId: user!.id,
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
                    if (t) setForm((f) => ({ ...f, prescription: t.content }));
                  }}
                >
                  <option value="">— Choisir un modèle —</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Diagnostic</label>
              <textarea
                rows={2}
                className={inputClass}
                value={form.diagnosis}
                onChange={(e) => setForm((f) => ({ ...f, diagnosis: e.target.value }))}
                placeholder="Diagnostic..."
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Prescription</label>
              <textarea
                rows={4}
                className={inputClass}
                value={form.prescription}
                onChange={(e) => setForm((f) => ({ ...f, prescription: e.target.value }))}
                placeholder="Prescription médicale..."
              />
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
                content={form.prescription}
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
          {!isClientMode && (
            <button
              onClick={handleGeneratePdf}
              className="flex items-center gap-1.5 px-3 py-2 text-sm border border-border rounded-md hover:bg-muted"
            >
              <FileText className="w-4 h-4 text-primary" />
              Générer Ordonnance PDF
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
        {(["info", "consultations", "documents"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium transition-colors ${
              tab === t
                ? "border-b-2 border-primary text-primary"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t === "info" ? "Informations" : t === "consultations" ? "Consultations" : "Documents"}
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
      </div>
    </div>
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
