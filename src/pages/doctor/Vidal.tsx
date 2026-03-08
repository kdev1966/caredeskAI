import { useState, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNetwork } from "@/contexts/NetworkContext";
import { useAuth } from "@/contexts/AuthContext";
import { Search, Pill } from "lucide-react";
import { MedicationDetailModal } from "@/components/MedicationDetailModal";

interface MedicationSuggestion {
  id: number;
  nom: string;
  dci: string | null;
  dosage: string | null;
  forme: string | null;
  is_generique: boolean;
  veic: string | null;
}

export default function VidalPage() {
  const { isClientMode, apiFetch } = useNetwork();
  const { token } = useAuth();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MedicationSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const search = useCallback(
    async (q: string) => {
      if (q.trim().length < 2) {
        setResults([]);
        return;
      }
      setLoading(true);
      try {
        if (isClientMode) {
          const res = (await apiFetch(
            `/api/medications/search?q=${encodeURIComponent(q)}`,
            token
          )) as MedicationSuggestion[];
          setResults(res);
        } else {
          const res = await invoke<MedicationSuggestion[]>("search_medications", { query: q });
          setResults(res);
        }
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    },
    [isClientMode, apiFetch, token]
  );

  const handleChange = (v: string) => {
    setQuery(v);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(v), 200);
  };

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Pill className="w-6 h-6 text-teal-600" />
          Vidal — Base médicaments AMM
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          Recherchez un médicament pour consulter sa fiche complète (indications, classe, tableau, VEIC)
        </p>
      </div>

      {/* Search */}
      <div className="relative mb-6">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <input
          type="text"
          className="w-full pl-10 pr-4 py-2.5 border border-border rounded-lg bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
          placeholder="Nom du médicament, DCI, classe..."
          value={query}
          onChange={(e) => handleChange(e.target.value)}
          autoFocus
        />
      </div>

      {/* Results */}
      {loading && <p className="text-sm text-muted-foreground">Recherche...</p>}

      {!loading && query.trim().length >= 2 && results.length === 0 && (
        <p className="text-sm text-muted-foreground">Aucun résultat pour « {query} »</p>
      )}

      {results.length > 0 && (
        <div className="border border-border rounded-lg overflow-hidden">
          {results.map((r, idx) => (
            <button
              key={r.id}
              className={`w-full px-4 py-3 text-left hover:bg-muted/50 transition-colors flex items-start justify-between gap-3 ${
                idx < results.length - 1 ? "border-b border-border" : ""
              }`}
              onClick={() => setSelectedId(r.id)}
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-medium text-sm">{r.nom}</span>
                  {r.is_generique && (
                    <span className="text-xs bg-blue-100 text-blue-700 rounded px-1">G</span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  {r.dosage && (
                    <span className="text-xs font-semibold text-primary">{r.dosage}</span>
                  )}
                  {r.forme && (
                    <span className="text-xs text-muted-foreground">{r.forme}</span>
                  )}
                  {r.dci && (
                    <span className="text-xs text-muted-foreground italic">{r.dci}</span>
                  )}
                </div>
              </div>
              {r.veic && (
                <span className="text-xs text-muted-foreground shrink-0">{r.veic}</span>
              )}
            </button>
          ))}
        </div>
      )}

      {query.trim().length < 2 && (
        <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
          <Pill className="w-12 h-12 mb-3 opacity-20" />
          <p className="text-sm">Saisissez au moins 2 caractères pour rechercher</p>
        </div>
      )}

      <MedicationDetailModal medicationId={selectedId} onClose={() => setSelectedId(null)} />
    </div>
  );
}
