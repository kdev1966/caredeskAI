import { useState, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import type { CabinetSettings, UpdateCabinetSettings } from "@/types/cabinet";

export function CabinetTab() {
  const { token } = useAuth();
  const [settings, setSettings] = useState<CabinetSettings | null>(null);
  const [form, setForm] = useState<UpdateCabinetSettings>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [insuranceOpts, setInsuranceOpts] = useState<string[]>([
    "private", "cnam_general", "cnam_public", "cnam_famille", "cnam_remboursement"
  ]);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    invoke<CabinetSettings>("get_cabinet_settings")
      .then((s) => {
        setSettings(s);
        setForm({
          cabinet_name: s.cabinet_name,
          address: s.address ?? "",
          phone: s.phone ?? "",
          doctor_name: s.doctor_name ?? "",
          doctor_specialty: s.doctor_specialty ?? "",
          doctor_order_number: s.doctor_order_number ?? "",
          consultation_fee: s.consultation_fee,
          cnam_generaliste_fee: s.cnam_generaliste_fee,
          cnam_specialiste_fee: s.cnam_specialiste_fee,
          cnam_ticket_generaliste: s.cnam_ticket_generaliste,
          cnam_ticket_specialiste: s.cnam_ticket_specialiste,
          duration_consultation: s.duration_consultation,
          duration_control: s.duration_control,
          duration_follow_up: s.duration_follow_up,
          duration_emergency: s.duration_emergency,
          insurance_options: s.insurance_options,
        });
        setInsuranceOpts(JSON.parse(s.insurance_options || '["private","cnam_general","cnam_public","cnam_famille","cnam_remboursement"]'));
      })
      .catch((err) => { console.error(err); });
    return () => { if (savedTimer.current) clearTimeout(savedTimer.current); };
  }, []);

  const toggleInsurance = (type: string) => {
    setInsuranceOpts((prev) => {
      const next = prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type];
      setForm((f) => ({ ...f, insurance_options: JSON.stringify(next) }));
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      await invoke("update_cabinet_settings", { token, data: form });
      setSaved(true);
      if (savedTimer.current) clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      toast.error("Erreur lors de la sauvegarde");
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  if (!settings) {
    return <div className="py-8 text-center text-muted-foreground text-sm">Chargement...</div>;
  }

  const field = (
    label: string,
    key: keyof UpdateCabinetSettings,
    type: string = "text"
  ) => (
    <div>
      <label className="block text-xs font-medium text-muted-foreground mb-1">{label}</label>
      <input
        type={type}
        value={String(form[key] ?? "")}
        onChange={(e) =>
          setForm((f) => ({
            ...f,
            [key]: type === "number" ? Number(e.target.value) : e.target.value,
          }))
        }
        className="w-full border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
      />
    </div>
  );

  return (
    <div className="space-y-4 max-w-lg">
      {field("Nom du cabinet", "cabinet_name")}
      {field("Adresse", "address")}
      {field("Téléphone", "phone")}
      {field("Nom du médecin", "doctor_name")}
      {field("Spécialité", "doctor_specialty")}
      {field("N° d'ordre", "doctor_order_number")}
      <div className="grid grid-cols-2 gap-3">
        {field("Tarif consultation privé (TND)", "consultation_fee", "number")}
      </div>
      <div className="border-t border-border pt-4">
        <p className="text-xs font-semibold text-muted-foreground mb-3 uppercase tracking-wide">Tarifs CNAM officiels (tiers-payant)</p>
        <div className="grid grid-cols-2 gap-3">
          {field("Tarif conventionnel généraliste (TND)", "cnam_generaliste_fee", "number")}
          {field("Ticket modérateur généraliste (TND)", "cnam_ticket_generaliste", "number")}
          {field("Tarif conventionnel spécialiste (TND)", "cnam_specialiste_fee", "number")}
          {field("Ticket modérateur spécialiste (TND)", "cnam_ticket_specialiste", "number")}
        </div>
        <p className="text-xs text-muted-foreground mt-2">
          Part CNAM = Tarif conventionnel − Ticket modérateur (patient paie le ticket modérateur au cabinet)
        </p>
      </div>
      <div className="border-t border-border pt-4">
        <p className="text-xs font-semibold text-muted-foreground mb-3 uppercase tracking-wide">Types d'assurance affichés</p>
        <div className="space-y-2">
          {([
            ["private", "Sans CNAM"],
            ["cnam_general", "Avec CNAM"],
            ["cnam_public", "Filière Publique (Carnet Bleu)"],
            ["cnam_famille", "Médecin de Famille (Carnet Jaune)"],
            ["cnam_remboursement", "Remboursement (Carnet Vert)"],
          ] as [string, string][]).map(([type, label]) => (
            <label key={type} className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={insuranceOpts.includes(type)}
                onChange={() => toggleInsurance(type)}
                className="w-4 h-4 accent-primary"
              />
              {label}
            </label>
          ))}
        </div>
      </div>
      <div className="border-t border-border pt-4">
        <p className="text-xs font-semibold text-muted-foreground mb-3 uppercase tracking-wide">Durées des consultations (minutes)</p>
        <div className="grid grid-cols-2 gap-3">
          {field("Consultation", "duration_consultation", "number")}
          {field("Contrôle", "duration_control", "number")}
          {field("Suivi", "duration_follow_up", "number")}
          {field("Urgence", "duration_emergency", "number")}
        </div>
      </div>
      <button
        onClick={save}
        disabled={saving}
        className="px-4 py-1.5 bg-primary text-primary-foreground text-sm rounded-md hover:opacity-90 disabled:opacity-50"
      >
        {saved ? "Enregistré ✓" : saving ? "Enregistrement..." : "Enregistrer"}
      </button>
    </div>
  );
}
