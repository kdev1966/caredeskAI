import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { SearchInput } from "@/components/ui/SearchInput";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DialogOverlay } from "@/components/ui/DialogOverlay";
import { Pagination } from "@/components/ui/Pagination";
import { formatDate } from "@/lib/format";
import type { Patient, PatientWithDetails, CreatePatient, UpdatePatient, PaginatedResponse } from "@/types/patient";
import { Plus, Eye, Pencil, Trash2, RotateCcw, AlertTriangle } from "lucide-react";

const PER_PAGE = 20;

// ─────────────────────────────────────────────────────────────────────────────
export default function PatientsPage() {
  const { token } = useAuth();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);

  // Dialogs
  const [formOpen, setFormOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [patientDetail, setPatientDetail] = useState<PatientWithDetails | null>(null);

  const loadPatients = useCallback(async () => {
    setLoading(true);
    try {
      if (searchQuery.trim()) {
        const result = await invoke<PaginatedResponse<Patient>>("search_patients", {
          query: searchQuery.trim(),
          page,
          perPage: PER_PAGE,
        });
        setPatients(result.data);
        setTotal(result.total);
      } else {
        const result = await invoke<PaginatedResponse<Patient>>("list_patients", {
          page,
          perPage: PER_PAGE,
          includeDeleted: false,
        });
        setPatients(result.data);
        setTotal(result.total);
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  }, [searchQuery, page]);

  useEffect(() => {
    loadPatients();
  }, [loadPatients]);

  const handleSearch = useCallback((q: string) => {
    setSearchQuery(q);
    setPage(1);
  }, []);

  const openDetail = async (patient: Patient) => {
    try {
      const detail = await invoke<PatientWithDetails>("get_patient", { id: patient.id });
      setPatientDetail(detail);
      setDetailOpen(true);
    } catch (err) {
      toast.error(String(err));
    }
  };

  const openEdit = (patient: Patient) => {
    setSelectedPatient(patient);
    setFormOpen(true);
  };

  const openDelete = (patient: Patient) => {
    setSelectedPatient(patient);
    setDeleteOpen(true);
  };

  const handleDelete = async () => {
    if (!selectedPatient) return;
    try {
      await invoke("delete_patient", { token, id: selectedPatient.id });
      toast.success("Patient supprimé.");
      setDeleteOpen(false);
      loadPatients();
    } catch (err) {
      toast.error(String(err));
    }
  };

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold">Patients</h1>
        <button
          onClick={() => { setSelectedPatient(null); setFormOpen(true); }}
          className="flex items-center gap-1.5 px-3 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
        >
          <Plus className="w-4 h-4" />
          Nouveau Patient
        </button>
      </div>

      <SearchInput
        placeholder="Nom, CIN, tél, fiche… ou date naissance (1980 / 25/12 / 25/12/1980)"
        onSearch={handleSearch}
        className="mb-4 max-w-md"
      />

      <div className="bg-background border border-border rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted-foreground text-xs border-b border-border bg-muted/50">
                <th className="text-left px-4 py-2.5">N° Fiche</th>
                <th className="text-left px-4 py-2.5">Nom</th>
                <th className="text-left px-4 py-2.5">Prénom</th>
                <th className="text-left px-4 py-2.5">Téléphone</th>
                <th className="text-left px-4 py-2.5">Naissance</th>
                <th className="text-left px-4 py-2.5">Assurance</th>
                <th className="text-left px-4 py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-muted-foreground">
                    Chargement...
                  </td>
                </tr>
              ) : patients.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-muted-foreground">
                    {searchQuery ? "Aucun résultat." : "Aucun patient enregistré."}
                  </td>
                </tr>
              ) : (
                patients.map((p) => (
                  <tr key={p.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                    <td className="px-4 py-2.5 font-mono text-sm font-bold">{p.file_number ?? "—"}</td>
                    <td className="px-4 py-2.5 font-medium">{p.last_name}</td>
                    <td className="px-4 py-2.5">{p.first_name}</td>
                    <td className="px-4 py-2.5">{p.phone ?? "—"}</td>
                    <td className="px-4 py-2.5">{formatDate(p.birth_date)}</td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={p.insurance_type} />
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1">
                        <ActionBtn title="Voir" onClick={() => openDetail(p)}>
                          <Eye className="w-3.5 h-3.5" />
                        </ActionBtn>
                        <ActionBtn title="Modifier" onClick={() => openEdit(p)}>
                          <Pencil className="w-3.5 h-3.5" />
                        </ActionBtn>
                        {p.deleted_at ? (
                          <ActionBtn title="Restaurer" onClick={async () => {
                            await invoke("restore_patient", { token, id: p.id });
                            toast.success("Patient restauré.");
                            loadPatients();
                          }}>
                            <RotateCcw className="w-3.5 h-3.5" />
                          </ActionBtn>
                        ) : (
                          <ActionBtn title="Supprimer" onClick={() => openDelete(p)} danger>
                            <Trash2 className="w-3.5 h-3.5" />
                          </ActionBtn>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} perPage={PER_PAGE} total={total} onPageChange={setPage} />
      </div>

      {/* Patient form dialog */}
      {formOpen && (
        <PatientFormDialog
          patient={selectedPatient}
          token={token!}
          onClose={() => setFormOpen(false)}
          onSaved={() => { setFormOpen(false); loadPatients(); }}
        />
      )}

      {/* Patient detail dialog */}
      {detailOpen && patientDetail && (
        <PatientDetailDialog
          detail={patientDetail}
          onClose={() => { setDetailOpen(false); setPatientDetail(null); }}
        />
      )}

      {/* Delete confirm */}
      <ConfirmDialog
        open={deleteOpen}
        title="Supprimer le patient"
        message={`Supprimer ${selectedPatient?.first_name} ${selectedPatient?.last_name} ? (soft delete — récupérable)`}
        confirmLabel="Supprimer"
        onConfirm={handleDelete}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
function ActionBtn({
  children,
  title,
  onClick,
  danger = false,
}: {
  children: React.ReactNode;
  title: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={`p-1.5 rounded border ${
        danger
          ? "border-red-200 text-destructive hover:bg-red-50"
          : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
interface PatientFormDialogProps {
  patient: Patient | null;
  token: string;
  onClose: () => void;
  onSaved: () => void;
}

function PatientFormDialog({ patient, token, onClose, onSaved }: PatientFormDialogProps) {
  const isEdit = !!patient;
  const [loading, setLoading] = useState(false);
  const [duplicates, setDuplicates] = useState<Patient[]>([]);
  const [dupChecked, setDupChecked] = useState(false);

  const [form, setForm] = useState({
    file_number: patient?.file_number ?? "",
    cin: patient?.cin ?? "",
    first_name: patient?.first_name ?? "",
    last_name: patient?.last_name ?? "",
    birth_date: patient?.birth_date ?? "",
    gender: patient?.gender ?? "",
    phone: patient?.phone ?? "",
    email: patient?.email ?? "",
    address: patient?.address ?? "",
    blood_type: patient?.blood_type ?? "",
    insurance_type: patient?.insurance_type ?? "private",
    cnam_number: patient?.cnam_number ?? "",
  });

  const set = (field: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [field]: e.target.value }));

  const [insuranceOpts, setInsuranceOpts] = useState<string[]>([
    "private", "cnam_general", "cnam_public", "cnam_famille", "cnam_remboursement"
  ]);

  useEffect(() => {
    invoke<import("@/types/cabinet").CabinetSettings>("get_cabinet_settings")
      .then((s) => {
        try {
          setInsuranceOpts(JSON.parse(s.insurance_options));
        } catch {
          // keep defaults
        }
      })
      .catch(() => {});
  }, []);

  const formatFileNumber = () => {
    const val = form.file_number.trim();
    if (!val) return;
    const match = val.match(/^(\d+)\/(\d{4})$/);
    if (match) {
      setForm((f) => ({ ...f, file_number: `${match[1].padStart(5, "0")}/${match[2]}` }));
    }
  };

  const checkDuplicate = async () => {
    if (!form.first_name || !form.last_name) return;
    const dups = await invoke<Patient[]>("check_duplicate", {
      firstName: form.first_name,
      lastName: form.last_name,
      birthDate: form.birth_date || null,
      cin: form.cin || null,
    });
    setDuplicates(dups.filter((d) => d.id !== patient?.id));
    setDupChecked(true);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!dupChecked && !isEdit) {
      await checkDuplicate();
    }
    setLoading(true);
    try {
      const data: CreatePatient | UpdatePatient = {
        file_number: form.file_number || undefined,
        cin: form.cin || undefined,
        first_name: form.first_name,
        last_name: form.last_name,
        birth_date: form.birth_date || undefined,
        gender: (form.gender as "M" | "F") || undefined,
        phone: form.phone || undefined,
        email: form.email || undefined,
        address: form.address || undefined,
        blood_type: form.blood_type || undefined,
        insurance_type: form.insurance_type as "private" | "cnam_general" | "cnam_public" | "cnam_famille" | "cnam_remboursement",
        cnam_number: form.cnam_number || undefined,
      };

      if (isEdit) {
        await invoke("update_patient", { token, id: patient.id, data });
        toast.success("Patient modifié.");
      } else {
        await invoke("create_patient", { token, data });
        toast.success("Patient créé.");
      }
      onSaved();
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <DialogOverlay onClose={onClose}>
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <h2 className="font-semibold">{isEdit ? "Modifier le patient" : "Nouveau patient"}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground text-lg leading-none">✕</button>
        </div>
        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          {duplicates.length > 0 && (
            <div className="flex items-start gap-2 p-3 bg-yellow-50 border border-yellow-200 rounded-md text-sm text-yellow-800">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <div>
                <strong>Doublon potentiel détecté :</strong>
                {duplicates.map((d) => (
                  <div key={d.id} className="mt-1">
                    {d.first_name} {d.last_name} — {d.ref_number} {d.cin ? `(CIN: ${d.cin})` : ""}
                  </div>
                ))}
                <p className="mt-1 text-xs">Vous pouvez continuer si c'est un patient différent.</p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Nom *">
              <input className={inputClass} value={form.last_name} onChange={set("last_name")} required onBlur={() => setDupChecked(false)} />
            </FormField>
            <FormField label="Prénom *">
              <input className={inputClass} value={form.first_name} onChange={set("first_name")} required onBlur={() => setDupChecked(false)} />
            </FormField>
            <FormField label="N° Fiche Patient">
              <input
                className={inputClass}
                value={form.file_number}
                onChange={set("file_number")}
                onBlur={formatFileNumber}
                placeholder="1234/2026"
                title="Format : 5 chiffres / année — ex: 1234/2026 → 01234/2026"
              />
            </FormField>
            <FormField label="CIN (8 chiffres)">
              <input className={inputClass} value={form.cin} onChange={set("cin")} maxLength={8} pattern="\d{8}" />
            </FormField>
            <FormField label="Date de naissance">
              <input type="date" className={inputClass} value={form.birth_date} onChange={set("birth_date")} />
            </FormField>
            <FormField label="Sexe">
              <select className={inputClass} value={form.gender} onChange={set("gender")}>
                <option value="">—</option>
                <option value="M">Masculin</option>
                <option value="F">Féminin</option>
              </select>
            </FormField>
            <FormField label="Groupe sanguin">
              <select className={inputClass} value={form.blood_type} onChange={set("blood_type")}>
                <option value="">—</option>
                {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Téléphone">
              <input className={inputClass} value={form.phone} onChange={set("phone")} />
            </FormField>
            <FormField label="Email">
              <input type="email" className={inputClass} value={form.email} onChange={set("email")} />
            </FormField>
            <FormField label="Assurance">
              <select className={inputClass} value={form.insurance_type} onChange={set("insurance_type")}>
                {([
                  ["private", "Sans CNAM"],
                  ["cnam_general", "Avec CNAM"],
                  ["cnam_public", "Filière Publique (Carnet Bleu)"],
                  ["cnam_famille", "Médecin de Famille (Carnet Jaune)"],
                  ["cnam_remboursement", "Remboursement (Carnet Vert)"],
                ] as [string, string][])
                  .filter(([type]) => insuranceOpts.includes(type))
                  .map(([type, label]) => (
                    <option key={type} value={type}>{label}</option>
                  ))}
              </select>
            </FormField>
            {form.insurance_type !== "private" && (
              <FormField label="N° CNAM">
                <input className={inputClass} value={form.cnam_number} onChange={set("cnam_number")} />
              </FormField>
            )}
          </div>
          <FormField label="Adresse">
            <input className={inputClass} value={form.address} onChange={set("address")} />
          </FormField>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm border border-border rounded-md hover:bg-muted">
              Annuler
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
            >
              {loading ? "Enregistrement..." : isEdit ? "Modifier" : "Créer"}
            </button>
          </div>
        </form>
      </div>
    </DialogOverlay>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
function PatientDetailDialog({ detail, onClose }: { detail: PatientWithDetails; onClose: () => void }) {
  const { patient, allergies, history } = detail;
  return (
    <DialogOverlay onClose={onClose}>
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div>
            <h2 className="font-semibold">{patient.last_name} {patient.first_name}</h2>
            <p className="text-xs text-muted-foreground font-mono">{patient.ref_number}</p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground text-lg leading-none">✕</button>
        </div>
        <div className="p-4 space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-2">
            {patient.file_number && <Detail label="N° Fiche Patient" value={patient.file_number} />}
            <Detail label="CIN" value={patient.cin} />
            <Detail label="Date de naissance" value={formatDate(patient.birth_date)} />
            <Detail label="Sexe" value={patient.gender === "M" ? "Masculin" : patient.gender === "F" ? "Féminin" : "—"} />
            <Detail label="Téléphone" value={patient.phone} />
            <Detail label="Email" value={patient.email} />
            <Detail label="Groupe sanguin" value={patient.blood_type} />
            <Detail label="Assurance">
              <StatusBadge status={patient.insurance_type} />
            </Detail>
            {patient.cnam_number && <Detail label="N° CNAM" value={patient.cnam_number} />}
          </div>

          {allergies.length > 0 && (
            <div>
              <h3 className="font-medium mb-2">Allergies</h3>
              <div className="space-y-1">
                {allergies.map((a) => (
                  <div key={a.id} className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-red-400 shrink-0" />
                    <span>{a.allergy}</span>
                    {a.severity && <StatusBadge status={a.severity} />}
                  </div>
                ))}
              </div>
            </div>
          )}

          {history.length > 0 && (
            <div>
              <h3 className="font-medium mb-2">Antécédents</h3>
              <div className="space-y-1">
                {history.map((h) => (
                  <div key={h.id} className="border border-border rounded p-2">
                    <p className="font-medium">{h.condition}</p>
                    {h.diagnosed_date && (
                      <p className="text-xs text-muted-foreground">{formatDate(h.diagnosed_date)}</p>
                    )}
                    {h.notes && <p className="text-xs text-muted-foreground mt-0.5">{h.notes}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </DialogOverlay>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared helpers
function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-muted-foreground mb-1">{label}</label>
      {children}
    </div>
  );
}

function Detail({
  label,
  value,
  children,
}: {
  label: string;
  value?: string | null;
  children?: React.ReactNode;
}) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      {children ?? <p className="font-medium">{value ?? "—"}</p>}
    </div>
  );
}

const inputClass =
  "w-full px-3 py-1.5 border border-border rounded-md bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary";
