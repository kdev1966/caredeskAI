import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useAuth } from "@/contexts/AuthContext";
import { useNetwork } from "@/contexts/NetworkContext";
import { useNavigate } from "react-router-dom";
import { Pagination } from "@/components/ui/Pagination";
import { SearchInput } from "@/components/ui/SearchInput";
import { formatDate } from "@/lib/format";
import type { Consultation } from "@/types/consultation";
import type { PaginatedResponse } from "@/types/patient";

const PER_PAGE = 20;

export default function ConsultationsPage() {
  const { user, token } = useAuth();
  const { isClientMode, apiFetch } = useNetwork();
  const navigate = useNavigate();
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const trimmed = query.trim();
      let result: PaginatedResponse<Consultation>;

      if (trimmed) {
        result = isClientMode
          ? await apiFetch(
              `/api/consultations/search?doctor_id=${user.id}&q=${encodeURIComponent(trimmed)}&page=${page}&per_page=${PER_PAGE}`,
              token
            )
          : await invoke("search_consultations", {
              doctorId: user.id,
              query: trimmed,
              page,
              perPage: PER_PAGE,
            });
      } else {
        result = isClientMode
          ? await apiFetch(
              `/api/consultations/doctor?doctor_id=${user.id}&page=${page}&per_page=${PER_PAGE}`,
              token
            )
          : await invoke("list_doctor_consultations", {
              doctorId: user.id,
              page,
              perPage: PER_PAGE,
            });
      }

      setConsultations(result.data);
      setTotal(result.total);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [user, token, page, query, isClientMode, apiFetch]);

  useEffect(() => {
    load();
  }, [load]);

  // Une nouvelle recherche repart de la première page
  const handleSearch = useCallback((value: string) => {
    setQuery(value);
    setPage(1);
  }, []);

  return (
    <div className="p-6">
      <h1 className="text-xl font-bold mb-4">Historique des consultations</h1>

      <SearchInput
        placeholder="Rechercher dans les diagnostics et les notes..."
        onSearch={handleSearch}
        className="mb-4 max-w-md"
      />

      <div className="bg-background border border-border rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted-foreground text-xs border-b border-border bg-muted/50">
                <th className="text-left px-4 py-2.5">Date</th>
                <th className="text-left px-4 py-2.5">Patient</th>
                <th className="text-left px-4 py-2.5">Diagnostic</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={4} className="text-center py-8 text-muted-foreground">
                    Chargement...
                  </td>
                </tr>
              ) : consultations.length === 0 ? (
                <tr>
                  <td colSpan={4} className="text-center py-8 text-muted-foreground">
                    {query.trim()
                      ? "Aucune consultation ne correspond à cette recherche."
                      : "Aucune consultation."}
                  </td>
                </tr>
              ) : (
                consultations.map((c) => (
                  <tr key={c.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {formatDate(c.created_at.split("T")[0])}
                    </td>
                    <td className="px-4 py-2.5">{c.patient_name ?? <span className="text-muted-foreground">#{c.patient_id}</span>}</td>
                    <td className="px-4 py-2.5 truncate max-w-xs">
                      {c.diagnosis ?? <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => navigate(`/patients/${c.patient_id}`)}
                        className="text-xs text-primary hover:underline"
                      >
                        Voir patient
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} perPage={PER_PAGE} total={total} onPageChange={setPage} />
      </div>
    </div>
  );
}
