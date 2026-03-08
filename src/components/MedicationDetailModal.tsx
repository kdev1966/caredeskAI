import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNetwork } from "@/contexts/NetworkContext";
import { useAuth } from "@/contexts/AuthContext";
import { X } from "lucide-react";

export interface MedicationDetail {
  id: number;
  nom: string;
  dci: string | null;
  dosage: string | null;
  forme: string | null;
  presentation: string | null;
  classe: string | null;
  sous_classe: string | null;
  laboratoire: string | null;
  amm: string | null;
  conditionnement: string | null;
  duree_conservation: number | null;
  tableau: string | null;
  indications: string | null;
  is_generique: boolean;
  veic: string | null;
}

const TABLEAU_LABELS: Record<string, { label: string; cls: string }> = {
  A: { label: "Sur ordonnance (A)", cls: "bg-orange-100 text-orange-800" },
  B: { label: "Stupéfiant / Psychotrope (B)", cls: "bg-red-100 text-red-800" },
  C: { label: "Sans ordonnance (C)", cls: "bg-green-100 text-green-800" },
  O: { label: "Homéopathique (O)", cls: "bg-gray-100 text-gray-700" },
};

const VEIC_CLS: Record<string, string> = {
  Vital: "bg-red-100 text-red-800",
  Essentiel: "bg-orange-100 text-orange-800",
  "Intermédiaire": "bg-yellow-100 text-yellow-800",
  Confort: "bg-gray-100 text-gray-700",
};

export function MedicationDetailModal({
  medicationId,
  onClose,
}: {
  medicationId: number | null;
  onClose: () => void;
}) {
  const { isClientMode, apiFetch } = useNetwork();
  const { token } = useAuth();
  const [detail, setDetail] = useState<MedicationDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (medicationId === null) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    const load = async () => {
      try {
        let d: MedicationDetail;
        if (isClientMode) {
          d = (await apiFetch(`/api/medications/${medicationId}`, token)) as MedicationDetail;
        } else {
          d = await invoke<MedicationDetail>("get_medication_detail", { id: medicationId });
        }
        if (!cancelled) setDetail(d);
      } catch (e) {
        if (!cancelled) setError(String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [medicationId, isClientMode, apiFetch, token]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  if (medicationId === null) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal
    >
      <div className="bg-background rounded-lg shadow-xl w-full max-w-lg mx-4 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <h2 className="font-semibold text-base">Fiche médicament</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {loading && <p className="text-sm text-muted-foreground">Chargement...</p>}
          {error && <p className="text-sm text-destructive">{error}</p>}
          {detail && (
            <>
              {/* Title + badges */}
              <div>
                <h3 className="text-lg font-bold">{detail.nom}</h3>
                {detail.dci && (
                  <p className="text-sm text-muted-foreground italic mt-0.5">{detail.dci}</p>
                )}
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {detail.tableau && TABLEAU_LABELS[detail.tableau] && (
                    <span
                      className={`text-xs px-2 py-0.5 rounded font-medium ${TABLEAU_LABELS[detail.tableau].cls}`}
                    >
                      {TABLEAU_LABELS[detail.tableau].label}
                    </span>
                  )}
                  {detail.is_generique && (
                    <span className="text-xs px-2 py-0.5 rounded font-medium bg-blue-100 text-blue-800">
                      Générique
                    </span>
                  )}
                  {detail.veic && VEIC_CLS[detail.veic] && (
                    <span className={`text-xs px-2 py-0.5 rounded font-medium ${VEIC_CLS[detail.veic]}`}>
                      {detail.veic}
                    </span>
                  )}
                </div>
              </div>

              {/* Details grid */}
              <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                {detail.dosage && (
                  <>
                    <dt className="text-muted-foreground">Dosage</dt>
                    <dd className="font-medium">{detail.dosage}</dd>
                  </>
                )}
                {detail.forme && (
                  <>
                    <dt className="text-muted-foreground">Forme</dt>
                    <dd>{detail.forme}</dd>
                  </>
                )}
                {detail.presentation && (
                  <>
                    <dt className="text-muted-foreground col-span-2">Présentation</dt>
                    <dd className="col-span-2 font-medium">{detail.presentation}</dd>
                  </>
                )}
                {detail.laboratoire && (
                  <>
                    <dt className="text-muted-foreground">Laboratoire</dt>
                    <dd>{detail.laboratoire}</dd>
                  </>
                )}
                {detail.classe && (
                  <>
                    <dt className="text-muted-foreground">Classe</dt>
                    <dd>{detail.classe}</dd>
                  </>
                )}
                {detail.sous_classe && (
                  <>
                    <dt className="text-muted-foreground col-span-2">Sous-classe</dt>
                    <dd className="col-span-2">{detail.sous_classe}</dd>
                  </>
                )}
                {detail.amm && (
                  <>
                    <dt className="text-muted-foreground">N° AMM</dt>
                    <dd className="font-mono text-xs">{detail.amm}</dd>
                  </>
                )}
                {detail.conditionnement && (
                  <>
                    <dt className="text-muted-foreground">Conditionnement</dt>
                    <dd>{detail.conditionnement}</dd>
                  </>
                )}
                {detail.duree_conservation !== null && (
                  <>
                    <dt className="text-muted-foreground">Conservation</dt>
                    <dd>{detail.duree_conservation} mois</dd>
                  </>
                )}
              </dl>

              {/* Indications */}
              {detail.indications && (
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">
                    Indications
                  </p>
                  <p className="text-sm leading-relaxed">{detail.indications}</p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
