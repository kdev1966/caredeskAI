import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Sparkles, Loader2, AlertTriangle, Check } from "lucide-react";

interface PropositionCode {
  code: string;
  libelle: string;
  /** Code CIM-10 correspondant, quand la nomenclature l'aligne. */
  code_cim10: string | null;
  score: number;
}

interface Props {
  diagnosis: string;
  selected: string | null;
  onSelect: (code: string | null) => void;
}

/**
 * Propose des codes de nomenclature pour un diagnostic saisi.
 *
 * Le produit retient la CISP-2 — écrite dans le vocabulaire de la consultation —
 * mais rien ici n'en dépend : le composant affiche ce que la nomenclature
 * chargée contient.
 *
 * Trois décisions, toutes issues de mesures et non de préférences :
 *
 * 1. **Plusieurs propositions, pas une.** L'évaluation a montré que le bon code
 *    figure dans les trois premiers pour la totalité des cas exploitables, là où
 *    le premier choix seul n'en couvre que 82 %. Afficher un code unique
 *    transformerait des hésitations légitimes en erreurs.
 * 2. **Déclenchement manuel.** Une proposition coûte plusieurs secondes ; la
 *    lancer à chaque frappe rendrait la saisie pénible et occuperait le moteur
 *    pour rien.
 * 3. **Rien n'est pré-sélectionné.** Le code n'est enregistré que si le médecin
 *    le désigne. C'est une proposition, pas une décision.
 */
export function CodeSuggestions({ diagnosis, selected, onSelect }: Props) {
  const [propositions, setPropositions] = useState<PropositionCode[] | null>(null);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const proposer = async () => {
    setChargement(true);
    setErreur(null);
    try {
      const r = await invoke<PropositionCode[]>("suggest_diagnostic_codes", {
        diagnosis,
        limit: 5,
      });
      setPropositions(r);
      if (r.length === 0) {
        setErreur("Aucun code ne correspond à ce diagnostic.");
      }
    } catch (e) {
      // Moteur éteint, disjoncté, ou classification non importée : on le dit
      // plutôt que de laisser une liste vide sans explication.
      setErreur(String(e));
      setPropositions(null);
    } finally {
      setChargement(false);
    }
  };

  const inactif = diagnosis.trim().length < 3;

  return (
    <div className="mt-2">
      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={proposer}
          disabled={inactif || chargement}
          className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-md border border-border
                     bg-muted/40 hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed"
          title={inactif ? "Saisir d'abord un diagnostic" : "Proposer un code"}
        >
          {chargement ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          {chargement ? "Recherche…" : "Proposer un code"}
        </button>

        {selected && (
          <span className="inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-md
                           bg-primary/10 text-primary border border-primary/30 font-medium">
            <Check className="w-3.5 h-3.5" />
            {selected}
            <button
              type="button"
              onClick={() => onSelect(null)}
              className="ml-0.5 opacity-60 hover:opacity-100"
              title="Retirer le code"
            >
              ×
            </button>
          </span>
        )}
      </div>

      {erreur && (
        <p className="mt-2 text-xs text-muted-foreground flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 mt-px flex-none text-orange-600" />
          {erreur}
        </p>
      )}

      {propositions && propositions.length > 0 && (
        <div className="mt-2 border border-border rounded-md overflow-hidden">
          <p className="px-3 py-1.5 text-[11px] text-muted-foreground bg-muted/50 border-b border-border">
            Propositions classées — <strong className="font-medium">à valider par le médecin</strong>.
            Rien n'est enregistré tant qu'un code n'est pas choisi.
          </p>
          <ul>
            {propositions.slice(0, 3).map((p, i) => (
              <li key={p.code} className="border-b border-border last:border-0">
                <button
                  type="button"
                  onClick={() => onSelect(p.code)}
                  className={`w-full text-left px-3 py-2 text-sm hover:bg-muted/40 flex items-baseline gap-2.5
                              ${selected === p.code ? "bg-primary/5" : ""}`}
                >
                  <span className="text-[11px] text-muted-foreground w-3 flex-none">{i + 1}</span>
                  <span className="font-mono text-xs font-medium w-16 flex-none">{p.code}</span>
                  <span className="text-muted-foreground flex-1">{p.libelle}</span>
                  {p.code_cim10 && (
                    <span
                      className="font-mono text-[10px] text-muted-foreground/70 flex-none"
                      title="Code CIM-10 correspondant"
                    >
                      {p.code_cim10}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
