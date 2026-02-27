import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useAuth } from "@/contexts/AuthContext";
import { useNetwork } from "@/contexts/NetworkContext";
import { useNavigate } from "react-router-dom";
import { formatDate } from "@/lib/format";
import { FileText } from "lucide-react";
import type { Document } from "@/types/document";

const DOC_LABELS: Record<string, string> = {
  prescription: "Ordonnance",
  certificate: "Certificat",
  lab_result: "Résultat labo",
  report: "Rapport",
  other: "Autre",
};

export default function DocumentsPage() {
  const { user, token } = useAuth();
  const { isClientMode, apiFetch } = useNetwork();
  const navigate = useNavigate();
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      if (isClientMode) {
        const result: { data: Document[] } = await apiFetch(
          `/api/documents/doctor?created_by=${user.id}`,
          token
        );
        setDocuments(result.data);
      } else {
        const docs = await invoke<Document[]>("list_doctor_documents", { createdBy: user.id });
        setDocuments(docs);
      }
    } catch {
      setDocuments([]);
    } finally {
      setLoading(false);
    }
  }, [user, token, isClientMode, apiFetch]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="p-6">
      <h1 className="text-xl font-bold mb-4">Documents</h1>

      <div className="bg-background border border-border rounded-lg overflow-hidden">
        {loading ? (
          <div className="text-center py-10 text-muted-foreground text-sm">Chargement...</div>
        ) : documents.length === 0 ? (
          <div className="text-center py-10 text-muted-foreground text-sm">
            Aucun document. Ouvrez une fiche patient pour voir ses documents.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted-foreground text-xs border-b border-border bg-muted/50">
                <th className="text-left px-4 py-2.5">Fichier</th>
                <th className="text-left px-4 py-2.5">Type</th>
                <th className="text-left px-4 py-2.5">Patient</th>
                <th className="text-left px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {documents.map((d) => (
                <tr key={d.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-primary shrink-0" />
                      <span className="truncate max-w-[200px]">{d.file_name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">
                    {DOC_LABELS[d.type] ?? d.type}
                  </td>
                  <td className="px-4 py-2.5">{d.patient_name ?? <span className="text-muted-foreground">#{d.patient_id}</span>}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">
                    {formatDate(d.created_at.split("T")[0])}
                  </td>
                  <td className="px-4 py-2.5 text-right space-x-3">
                    {!isClientMode && (
                      <button
                        onClick={() => invoke("open_file", { path: d.file_path }).catch(() => {})}
                        className="text-xs text-primary hover:underline"
                      >
                        Ouvrir
                      </button>
                    )}
                    <button
                      onClick={() => navigate(`/patients/${d.patient_id}`)}
                      className="text-xs text-muted-foreground hover:underline"
                    >
                      Voir patient
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
