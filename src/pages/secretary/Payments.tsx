import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Pagination } from "@/components/ui/Pagination";
import { formatDate, formatTND } from "@/lib/format";
import type { Payment, PaymentMethod, PaymentStatus } from "@/types/payment";
import type { Patient, PaginatedResponse } from "@/types/patient";
import type { CabinetSettings } from "@/types/cabinet";
import { Plus, X, ShieldCheck, FileText, Printer, BarChart3 } from "lucide-react";
import type { CnamReportLine, MonthlyReportLine } from "@/types/payment";

const PER_PAGE = 20;

const METHOD_LABELS: Record<string, string> = {
  cash: "Espèces",
  card: "Carte",
  check: "Chèque",
  transfer: "Virement",
};

export default function PaymentsPage() {
  const { token } = useAuth();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editPayment, setEditPayment] = useState<Payment | null>(null);
  const [rapportOpen, setRapportOpen] = useState(false);
  const [rapportMensuelOpen, setRapportMensuelOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [todayTotal, setTodayTotal] = useState(0);
  const [todayCnam, setTodayCnam] = useState(0);

  const [filterDate, setFilterDate] = useState("");
  const [filterStatus, setFilterStatus] = useState("");

  const loadPayments = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke<PaginatedResponse<Payment>>("list_payments", {
        page,
        perPage: PER_PAGE,
        filterDate: filterDate || null,
        filterStatus: filterStatus || null,
      });
      setPayments(result.data);
      setTotal(result.total);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  }, [page, filterDate, filterStatus]);

  const loadTodayStats = useCallback(async () => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const result = await invoke<PaginatedResponse<Payment>>("list_payments", {
        page: 1,
        perPage: 9999,
        filterDate: today,
        filterStatus: null,
      });
      const paid = result.data.filter((p) => p.status === "paid");
      // Encaissé = montant complet si CNAM reçu, sinon part patient seulement (amount - cnam_amount)
      const total = paid.reduce((s, p) => s + (p.is_cnam && !p.cnam_paid_at ? p.amount - p.cnam_amount : p.amount), 0);
      // Part CNAM non encore reçue
      const cnam = paid.filter((p) => p.is_cnam && !p.cnam_paid_at).reduce((s, p) => s + p.cnam_amount, 0);
      setTodayTotal(total);
      setTodayCnam(cnam);
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    loadPayments();
    loadTodayStats();
  }, [loadPayments, loadTodayStats]);

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold">Paiements</h1>
        <div className="flex gap-2">
          <button
            onClick={() => setRapportMensuelOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-sm border border-border rounded-md hover:bg-muted"
          >
            <BarChart3 className="w-4 h-4" />
            Rapport mensuel
          </button>
          <button
            onClick={() => setRapportOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-sm border border-border rounded-md hover:bg-muted"
          >
            <FileText className="w-4 h-4" />
            Rapport CNAM
          </button>
          <button
            onClick={() => setFormOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90"
          >
            <Plus className="w-4 h-4" />
            Nouveau Paiement
          </button>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-4 mb-4">
        <div className="bg-background border border-border rounded-lg p-3">
          <p className="text-xs text-muted-foreground">Encaissé en caisse (aujourd'hui)</p>
          <p className="text-lg font-bold text-green-600">{formatTND(todayTotal)}</p>
        </div>
        <div className="bg-background border border-border rounded-lg p-3">
          <p className="text-xs text-muted-foreground">Part CNAM en attente (aujourd'hui)</p>
          <p className="text-lg font-bold text-amber-600">{formatTND(todayCnam)}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-3 mb-4">
        <input
          type="date"
          value={filterDate}
          onChange={(e) => { setFilterDate(e.target.value); setPage(1); }}
          className="px-3 py-1.5 text-sm border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/50"
        />
        <select
          value={filterStatus}
          onChange={(e) => { setFilterStatus(e.target.value); setPage(1); }}
          className="px-3 py-1.5 text-sm border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/50"
        >
          <option value="">Tous les statuts</option>
          <option value="paid">Payé</option>
          <option value="pending">En attente</option>
          <option value="cancelled">Annulé</option>
          <option value="refunded">Remboursé</option>
        </select>
        {(filterDate || filterStatus) && (
          <button
            onClick={() => { setFilterDate(""); setFilterStatus(""); setPage(1); }}
            className="px-3 py-1.5 text-sm border border-border rounded-md hover:bg-muted"
          >
            Effacer
          </button>
        )}
      </div>

      <div className="bg-background border border-border rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-muted-foreground text-xs border-b border-border bg-muted/50">
                <th className="text-left px-4 py-2.5">Date</th>
                <th className="text-left px-4 py-2.5">Patient</th>
                <th className="text-right px-4 py-2.5">Encaissé</th>
                <th className="text-right px-4 py-2.5">Part CNAM</th>
                <th className="text-left px-4 py-2.5">Méthode</th>
                <th className="text-left px-4 py-2.5">Statut</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="text-center py-8 text-muted-foreground">Chargement...</td></tr>
              ) : payments.length === 0 ? (
                <tr><td colSpan={7} className="text-center py-8 text-muted-foreground">Aucun paiement.</td></tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="border-b border-border last:border-0 hover:bg-muted/30 cursor-pointer" onClick={() => setEditPayment(p)}>
                    <td className="px-4 py-2.5">{formatDate(p.paid_at.slice(0, 10))}</td>
                    <td className="px-4 py-2.5">{p.patient_name ?? <span className="text-muted-foreground">#{p.patient_id}</span>}</td>
                    <td className="px-4 py-2.5 text-right font-medium">
                      {formatTND(p.is_cnam ? p.amount - p.cnam_amount : p.amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {p.is_cnam ? (
                        <span className={p.cnam_paid_at ? "text-green-600" : "text-amber-600"}>
                          {formatTND(p.cnam_amount)}
                        </span>
                      ) : "—"}
                    </td>
                    <td className="px-4 py-2.5">{METHOD_LABELS[p.method] ?? p.method}</td>
                    <td className="px-4 py-2.5"><StatusBadge status={p.status} /></td>
                    <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                      {p.is_cnam && p.status === "paid" && !p.cnam_paid_at && (
                        <button
                          title="Valider remboursement CNAM reçu"
                          onClick={async () => {
                            try {
                              await invoke("mark_cnam_paid", { token, id: p.id });
                              loadPayments();
                              loadTodayStats();
                            } catch (err) { toast.error(String(err)); }
                          }}
                          className="flex items-center gap-1 px-2 py-1 text-xs bg-amber-50 border border-amber-200 text-amber-700 rounded hover:bg-amber-100"
                        >
                          <ShieldCheck className="w-3 h-3" />
                          CNAM reçu
                        </button>
                      )}
                      {p.is_cnam && p.cnam_paid_at && (
                        <span className="flex items-center gap-1 text-xs text-green-600">
                          <ShieldCheck className="w-3 h-3" />
                          Remboursé
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} perPage={PER_PAGE} total={total} onPageChange={setPage} />
        {todayCnam > 0 && (
          <p className="text-xs text-muted-foreground px-4 py-2 border-t border-border">
            <ShieldCheck className="inline w-3 h-3 text-amber-500 mr-1" />
            Part CNAM en attente aujourd'hui : <strong className="text-amber-600">{formatTND(todayCnam)}</strong> — cliquer sur "CNAM reçu" pour valider le remboursement
          </p>
        )}
      </div>

      {formOpen && (
        <PaymentFormDialog
          onClose={() => setFormOpen(false)}
          onSaved={() => { setFormOpen(false); loadPayments(); loadTodayStats(); }}
        />
      )}

      {editPayment && (
        <PaymentEditDialog
          payment={editPayment}
          onClose={() => setEditPayment(null)}
          onSaved={() => { setEditPayment(null); loadPayments(); loadTodayStats(); }}
        />
      )}

      {rapportOpen && (
        <RapportCnamModal onClose={() => setRapportOpen(false)} />
      )}

      {rapportMensuelOpen && (
        <RapportMensuelModal onClose={() => setRapportMensuelOpen(false)} />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
const STATUS_LABELS: Record<string, string> = {
  paid: "Payé",
  pending: "En attente",
  cancelled: "Annulé",
  refunded: "Remboursé",
};

const METHOD_LABELS_FR: Record<string, string> = {
  cash: "Espèces",
  card: "Carte",
  check: "Chèque",
  transfer: "Virement",
};

function RapportMensuelModal({ onClose }: { onClose: () => void }) {
  const currentMonth = new Date().toISOString().slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [lines, setLines] = useState<MonthlyReportLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [cabinetSettings, setCabinetSettings] = useState<CabinetSettings | null>(null);

  useEffect(() => {
    invoke<CabinetSettings>("get_cabinet_settings").then(setCabinetSettings).catch(console.error);
  }, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke<MonthlyReportLine[]>("get_monthly_report", { month });
      setLines(result);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => { loadReport(); }, [loadReport]);

  // Computed stats
  const paid = lines.filter((l) => l.status === "paid");
  const totalEncaisse = paid.reduce((s, l) => s + l.patient_share, 0);
  const totalCnamPart = paid.filter((l) => l.is_cnam).reduce((s, l) => s + l.cnam_amount, 0);
  const totalBrut = paid.reduce((s, l) => s + l.amount, 0);
  const totalPending = lines.filter((l) => l.status === "pending").reduce((s, l) => s + l.amount, 0);
  const totalRefunded = lines.filter((l) => l.status === "refunded").reduce((s, l) => s + l.amount, 0);

  const byMethod: Record<string, { count: number; total: number }> = {};
  for (const l of paid) {
    if (!byMethod[l.method]) byMethod[l.method] = { count: 0, total: 0 };
    byMethod[l.method].count++;
    byMethod[l.method].total += l.patient_share;
  }

  const monthLabel = new Date(month + "-01").toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  const generatedAt = new Date().toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
  const cabinetName = cabinetSettings?.cabinet_name ?? "Cabinet médical";
  const doctorName = cabinetSettings?.doctor_name ?? "";

  return (
    <>
      <style>{`
        @media print {
          body > * { visibility: hidden !important; }
          #rapport-mensuel-print { visibility: visible !important; display: block !important; position: fixed; inset: 0; background: white; z-index: 99999; padding: 24px; font-family: Arial, sans-serif; }
          #rapport-mensuel-print * { visibility: visible !important; }
          .no-print { display: none !important; }
        }
        @media screen {
          #rapport-mensuel-print { display: none; }
        }
      `}</style>

      {/* Print-only content */}
      <div id="rapport-mensuel-print">
        <div style={{ marginBottom: 16 }}>
          <h1 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>{cabinetName}</h1>
          {doctorName && <p style={{ fontSize: 13, margin: "2px 0" }}>{doctorName}</p>}
          <h2 style={{ fontSize: 15, fontWeight: 600, margin: "6px 0 2px" }}>Rapport mensuel des paiements — {monthLabel}</h2>
          <p style={{ fontSize: 11, color: "#666", margin: 0 }}>Généré le {generatedAt}</p>
        </div>

        {/* Summary grid */}
        <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 16, fontSize: 12 }}>
          <tbody>
            <tr>
              <td style={{ padding: "4px 12px 4px 0", fontWeight: 600 }}>Total encaissé (part patient)</td>
              <td style={{ padding: "4px 0", fontWeight: 700 }}>{formatTND(totalEncaisse)}</td>
              <td style={{ padding: "4px 12px", fontWeight: 600 }}>Part CNAM (tiers-payant)</td>
              <td style={{ padding: "4px 0", fontWeight: 700 }}>{formatTND(totalCnamPart)}</td>
            </tr>
            <tr>
              <td style={{ padding: "4px 12px 4px 0", fontWeight: 600 }}>Total brut (honoraires)</td>
              <td style={{ padding: "4px 0" }}>{formatTND(totalBrut)}</td>
              <td style={{ padding: "4px 12px", fontWeight: 600 }}>En attente</td>
              <td style={{ padding: "4px 0" }}>{formatTND(totalPending)}</td>
            </tr>
            {totalRefunded > 0 && (
              <tr>
                <td style={{ padding: "4px 12px 4px 0", fontWeight: 600 }}>Remboursé</td>
                <td style={{ padding: "4px 0" }}>{formatTND(totalRefunded)}</td>
                <td></td><td></td>
              </tr>
            )}
          </tbody>
        </table>

        {/* By method */}
        {Object.keys(byMethod).length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <h3 style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, borderBottom: "1px solid #000", paddingBottom: 2 }}>Répartition par mode de règlement (payé)</h3>
            <table style={{ borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: "left", padding: "2px 16px 2px 0" }}>Mode</th>
                  <th style={{ textAlign: "right", padding: "2px 16px 2px 0" }}>Nb</th>
                  <th style={{ textAlign: "right", padding: "2px 0" }}>Montant encaissé</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(byMethod).map(([method, stat]) => (
                  <tr key={method}>
                    <td style={{ padding: "2px 16px 2px 0" }}>{METHOD_LABELS_FR[method] ?? method}</td>
                    <td style={{ textAlign: "right", padding: "2px 16px 2px 0" }}>{stat.count}</td>
                    <td style={{ textAlign: "right", padding: "2px 0" }}>{formatTND(stat.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Detail table */}
        <h3 style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, borderBottom: "1px solid #000", paddingBottom: 2 }}>Détail des paiements ({lines.length} ligne{lines.length !== 1 ? "s" : ""})</h3>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
          <thead>
            <tr style={{ borderBottom: "2px solid #000" }}>
              <th style={{ textAlign: "left", padding: "3px 6px" }}>Date</th>
              <th style={{ textAlign: "left", padding: "3px 6px" }}>Patient</th>
              <th style={{ textAlign: "right", padding: "3px 6px" }}>Montant</th>
              <th style={{ textAlign: "right", padding: "3px 6px" }}>Part patient</th>
              <th style={{ textAlign: "left", padding: "3px 6px" }}>Mode</th>
              <th style={{ textAlign: "left", padding: "3px 6px" }}>Statut</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} style={{ borderBottom: "1px solid #eee" }}>
                <td style={{ padding: "2px 6px" }}>{l.date ? formatDate(l.date) : "—"}</td>
                <td style={{ padding: "2px 6px" }}>{l.patient_name ?? "—"}</td>
                <td style={{ padding: "2px 6px", textAlign: "right" }}>{formatTND(l.amount)}</td>
                <td style={{ padding: "2px 6px", textAlign: "right" }}>{formatTND(l.patient_share)}</td>
                <td style={{ padding: "2px 6px" }}>{METHOD_LABELS_FR[l.method] ?? l.method}</td>
                <td style={{ padding: "2px 6px" }}>{STATUS_LABELS[l.status] ?? l.status}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr style={{ borderTop: "2px solid #000", fontWeight: 700 }}>
              <td colSpan={2} style={{ padding: "3px 6px" }}>Total ({paid.length} payé{paid.length !== 1 ? "s" : ""})</td>
              <td style={{ padding: "3px 6px", textAlign: "right" }}>{formatTND(totalBrut)}</td>
              <td style={{ padding: "3px 6px", textAlign: "right" }}>{formatTND(totalEncaisse + totalCnamPart)}</td>
              <td colSpan={2}></td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Modal UI */}
      <div className="fixed inset-0 z-50 flex items-center justify-center no-print">
        <div className="absolute inset-0 bg-black/40" onClick={onClose} />
        <div className="relative bg-background rounded-lg border border-border shadow-lg w-full max-w-4xl mx-4 max-h-[90vh] flex flex-col">
          {/* Header */}
          <div className="p-4 border-b border-border flex items-center justify-between">
            <h2 className="font-semibold">Rapport mensuel des paiements</h2>
            <button onClick={onClose}><X className="w-4 h-4 text-muted-foreground" /></button>
          </div>

          {/* Month picker */}
          <div className="p-4 border-b border-border flex items-center gap-3 flex-wrap">
            <label className="text-sm font-medium">Mois :</label>
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className={inputClass + " w-auto"}
            />
            <span className="text-sm text-muted-foreground ml-auto">
              {lines.length} ligne{lines.length !== 1 ? "s" : ""}
            </span>
          </div>

          {/* Summary cards */}
          {!loading && lines.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-4 pt-3">
              <div className="bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-lg p-3">
                <p className="text-xs text-green-700 dark:text-green-400 font-medium">Encaissé (part patient)</p>
                <p className="text-base font-bold text-green-700 dark:text-green-300">{formatTND(totalEncaisse)}</p>
              </div>
              <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
                <p className="text-xs text-blue-700 dark:text-blue-400 font-medium">Part CNAM tiers-payant</p>
                <p className="text-base font-bold text-blue-700 dark:text-blue-300">{formatTND(totalCnamPart)}</p>
              </div>
              <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg p-3">
                <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">En attente</p>
                <p className="text-base font-bold text-amber-700 dark:text-amber-300">{formatTND(totalPending)}</p>
              </div>
              <div className="bg-muted border border-border rounded-lg p-3">
                <p className="text-xs text-muted-foreground font-medium">Total brut (honoraires)</p>
                <p className="text-base font-bold">{formatTND(totalBrut)}</p>
              </div>
            </div>
          )}

          {/* By method */}
          {!loading && Object.keys(byMethod).length > 0 && (
            <div className="px-4 pt-3">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Répartition par mode de règlement (paiements encaissés)</p>
              <div className="flex gap-2 flex-wrap">
                {Object.entries(byMethod).map(([method, stat]) => (
                  <div key={method} className="flex items-center gap-2 px-3 py-1.5 bg-muted rounded-md text-sm">
                    <span className="font-medium">{METHOD_LABELS_FR[method] ?? method}</span>
                    <span className="text-muted-foreground">·</span>
                    <span>{stat.count} acte{stat.count !== 1 ? "s" : ""}</span>
                    <span className="text-muted-foreground">·</span>
                    <span className="font-semibold">{formatTND(stat.total)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Table */}
          <div className="flex-1 overflow-auto mt-3">
            {loading ? (
              <p className="text-center py-8 text-muted-foreground text-sm">Chargement...</p>
            ) : lines.length === 0 ? (
              <p className="text-center py-8 text-muted-foreground text-sm">Aucun paiement pour ce mois.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted-foreground text-xs border-b border-border bg-muted/50 sticky top-0">
                    <th className="text-left px-4 py-2.5">Date</th>
                    <th className="text-left px-4 py-2.5">Patient</th>
                    <th className="text-right px-4 py-2.5">Montant</th>
                    <th className="text-right px-4 py-2.5">Part patient</th>
                    <th className="text-right px-4 py-2.5">Part CNAM</th>
                    <th className="text-left px-4 py-2.5">Mode</th>
                    <th className="text-left px-4 py-2.5">Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i} className="border-b border-border last:border-0 hover:bg-muted/30">
                      <td className="px-4 py-2">{l.date ? formatDate(l.date) : "—"}</td>
                      <td className="px-4 py-2">{l.patient_name ?? "—"}</td>
                      <td className="px-4 py-2 text-right font-medium">{formatTND(l.amount)}</td>
                      <td className="px-4 py-2 text-right">{formatTND(l.patient_share)}</td>
                      <td className="px-4 py-2 text-right">
                        {l.is_cnam ? <span className="text-blue-600">{formatTND(l.cnam_amount)}</span> : "—"}
                      </td>
                      <td className="px-4 py-2">{METHOD_LABELS_FR[l.method] ?? l.method}</td>
                      <td className="px-4 py-2"><StatusBadge status={l.status} /></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border font-semibold bg-muted/30">
                    <td colSpan={2} className="px-4 py-2.5 text-sm">Total ({paid.length} payé{paid.length !== 1 ? "s" : ""})</td>
                    <td className="px-4 py-2.5 text-right">{formatTND(totalBrut)}</td>
                    <td className="px-4 py-2.5 text-right text-green-600">{formatTND(totalEncaisse)}</td>
                    <td className="px-4 py-2.5 text-right text-blue-600">{formatTND(totalCnamPart)}</td>
                    <td colSpan={2}></td>
                  </tr>
                </tfoot>
              </table>
            )}
          </div>

          {/* Footer */}
          <div className="p-4 border-t border-border flex justify-end gap-2">
            <button onClick={onClose} className="px-4 py-2 text-sm border border-border rounded-md hover:bg-muted">
              Fermer
            </button>
            <button
              onClick={() => window.print()}
              disabled={lines.length === 0}
              className="flex items-center gap-1.5 px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              Imprimer / PDF
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
const STATUS_LABELS_FR: Record<string, string> = {
  paid: "Payé",
  pending: "En attente",
  cancelled: "Annulé",
  refunded: "Remboursé",
};

function RapportCnamModal({ onClose }: { onClose: () => void }) {
  const currentMonth = new Date().toISOString().slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [lines, setLines] = useState<CnamReportLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [cabinetName, setCabinetName] = useState("");

  useEffect(() => {
    invoke<CabinetSettings>("get_cabinet_settings")
      .then((s) => setCabinetName(s.cabinet_name ?? "Cabinet médical"))
      .catch(console.error);
  }, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke<CnamReportLine[]>("get_cnam_report", { month });
      setLines(result);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => { loadReport(); }, [loadReport]);

  const totalAmount = lines.reduce((s, l) => s + l.amount, 0);
  const totalCnam = lines.reduce((s, l) => s + l.cnam_amount, 0);
  const totalPatient = lines.reduce((s, l) => s + l.patient_share, 0);

  const monthLabel = new Date(month + "-01").toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  const generatedAt = new Date().toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });

  return (
    <>
      {/* Print styles injected via <style> */}
      <style>{`
        @media print {
          body > * { visibility: hidden !important; }
          #cnam-rapport-print { visibility: visible !important; display: block !important; position: fixed; inset: 0; background: white; z-index: 99999; padding: 24px; }
          #cnam-rapport-print * { visibility: visible !important; }
          .no-print { display: none !important; }
        }
        @media screen {
          #cnam-rapport-print { display: none; }
        }
      `}</style>

      {/* Print-only content rendered outside the modal overlay */}
      <div id="cnam-rapport-print">
        <div style={{ marginBottom: 16 }}>
          <h1 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>{cabinetName}</h1>
          <h2 style={{ fontSize: 14, fontWeight: 600, margin: "4px 0" }}>Rapport CNAM — {monthLabel}</h2>
          <p style={{ fontSize: 11, color: "#666", margin: 0 }}>Généré le {generatedAt}</p>
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr style={{ borderBottom: "2px solid #000" }}>
              <th style={{ textAlign: "left", padding: "4px 8px" }}>Date</th>
              <th style={{ textAlign: "left", padding: "4px 8px" }}>Patient</th>
              <th style={{ textAlign: "right", padding: "4px 8px" }}>Total</th>
              <th style={{ textAlign: "right", padding: "4px 8px" }}>Part CNAM</th>
              <th style={{ textAlign: "right", padding: "4px 8px" }}>Part patient</th>
              <th style={{ textAlign: "left", padding: "4px 8px" }}>Statut</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} style={{ borderBottom: "1px solid #ddd" }}>
                <td style={{ padding: "3px 8px" }}>{l.date ? formatDate(l.date) : "—"}</td>
                <td style={{ padding: "3px 8px" }}>{l.patient_name ?? "—"}</td>
                <td style={{ padding: "3px 8px", textAlign: "right" }}>{formatTND(l.amount)}</td>
                <td style={{ padding: "3px 8px", textAlign: "right" }}>{formatTND(l.cnam_amount)}</td>
                <td style={{ padding: "3px 8px", textAlign: "right" }}>{formatTND(l.patient_share)}</td>
                <td style={{ padding: "3px 8px" }}>{STATUS_LABELS_FR[l.status] ?? l.status}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr style={{ borderTop: "2px solid #000", fontWeight: 700 }}>
              <td colSpan={2} style={{ padding: "4px 8px" }}>Total ({lines.length} acte{lines.length !== 1 ? "s" : ""})</td>
              <td style={{ padding: "4px 8px", textAlign: "right" }}>{formatTND(totalAmount)}</td>
              <td style={{ padding: "4px 8px", textAlign: "right" }}>{formatTND(totalCnam)}</td>
              <td style={{ padding: "4px 8px", textAlign: "right" }}>{formatTND(totalPatient)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Modal UI */}
      <div className="fixed inset-0 z-50 flex items-center justify-center no-print">
        <div className="absolute inset-0 bg-black/40" onClick={onClose} />
        <div className="relative bg-background rounded-lg border border-border shadow-lg w-full max-w-3xl mx-4 max-h-[90vh] flex flex-col">
          <div className="p-4 border-b border-border flex items-center justify-between">
            <h2 className="font-semibold">Rapport CNAM mensuel</h2>
            <button onClick={onClose}><X className="w-4 h-4 text-muted-foreground" /></button>
          </div>

          <div className="p-4 border-b border-border flex items-center gap-3">
            <label className="text-sm font-medium">Mois :</label>
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className={inputClass + " w-auto"}
            />
            <span className="text-sm text-muted-foreground ml-auto">
              {lines.length} acte{lines.length !== 1 ? "s" : ""} CNAM
            </span>
          </div>

          <div className="flex-1 overflow-auto">
            {loading ? (
              <p className="text-center py-8 text-muted-foreground text-sm">Chargement...</p>
            ) : lines.length === 0 ? (
              <p className="text-center py-8 text-muted-foreground text-sm">Aucun paiement CNAM pour ce mois.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted-foreground text-xs border-b border-border bg-muted/50 sticky top-0">
                    <th className="text-left px-4 py-2.5">Date</th>
                    <th className="text-left px-4 py-2.5">Patient</th>
                    <th className="text-right px-4 py-2.5">Total</th>
                    <th className="text-right px-4 py-2.5">Part CNAM</th>
                    <th className="text-right px-4 py-2.5">Part patient</th>
                    <th className="text-left px-4 py-2.5">Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i} className="border-b border-border last:border-0 hover:bg-muted/30">
                      <td className="px-4 py-2.5">{l.date ? formatDate(l.date) : "—"}</td>
                      <td className="px-4 py-2.5">{l.patient_name ?? "—"}</td>
                      <td className="px-4 py-2.5 text-right font-medium">{formatTND(l.amount)}</td>
                      <td className="px-4 py-2.5 text-right text-blue-600">{formatTND(l.cnam_amount)}</td>
                      <td className="px-4 py-2.5 text-right">{formatTND(l.patient_share)}</td>
                      <td className="px-4 py-2.5"><StatusBadge status={l.status} /></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border font-semibold bg-muted/30">
                    <td colSpan={2} className="px-4 py-2.5 text-sm">Total</td>
                    <td className="px-4 py-2.5 text-right">{formatTND(totalAmount)}</td>
                    <td className="px-4 py-2.5 text-right text-blue-600">{formatTND(totalCnam)}</td>
                    <td className="px-4 py-2.5 text-right">{formatTND(totalPatient)}</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            )}
          </div>

          <div className="p-4 border-t border-border flex justify-end gap-2">
            <button onClick={onClose} className="px-4 py-2 text-sm border border-border rounded-md hover:bg-muted">
              Fermer
            </button>
            <button
              onClick={() => window.print()}
              disabled={lines.length === 0}
              className="flex items-center gap-1.5 px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              Imprimer
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
function PaymentFormDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { token } = useAuth();
  const [loading, setLoading] = useState(false);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [patientSearch, setPatientSearch] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [cabinetSettings, setCabinetSettings] = useState<CabinetSettings | null>(null);
  const [form, setForm] = useState({
    patient_id: "",
    amount: "",
    method: "cash" as PaymentMethod,
    is_cnam: false,
    cnam_amount: "",
    notes: "",
  });

  useEffect(() => {
    invoke<CabinetSettings>("get_cabinet_settings").then(setCabinetSettings).catch((err) => { console.error(err); });
  }, []);

  useEffect(() => {
    if (patientSearch.length >= 2) {
      invoke<{ data: Patient[] }>("search_patients", { query: patientSearch, page: 1, perPage: 10 })
        .then((r) => setPatients(r.data))
        .catch((err) => { console.error(err); });
    }
  }, [patientSearch]);

  // Auto-set is_cnam + montants CNAM (tiers-payant : cnam_famille uniquement)
  useEffect(() => {
    if (!selectedPatient) return;
    const isTiersPayant = selectedPatient.insurance_type === "cnam_famille";
    if (!isTiersPayant) {
      setForm((f) => ({ ...f, is_cnam: false, patient_id: selectedPatient.id.toString() }));
      return;
    }
    const isSpecialist = !!cabinetSettings?.doctor_specialty &&
      !cabinetSettings.doctor_specialty.toLowerCase().includes("général");
    const cnamFee = isSpecialist
      ? (cabinetSettings?.cnam_specialiste_fee ?? 45)
      : (cabinetSettings?.cnam_generaliste_fee ?? 30);
    const cnamTicket = isSpecialist
      ? (cabinetSettings?.cnam_ticket_specialiste ?? 13.5)
      : (cabinetSettings?.cnam_ticket_generaliste ?? 9);
    setForm((f) => ({
      ...f,
      is_cnam: true,
      patient_id: selectedPatient.id.toString(),
      // amount = honoraire réel du médecin, cnam_amount = part fixe CNAM (indépendant du dépassement)
      amount: (cabinetSettings?.consultation_fee ?? cnamFee).toFixed(3),
      cnam_amount: (cnamFee - cnamTicket).toFixed(3),
    }));
  }, [selectedPatient, cabinetSettings]);

  const set = (field: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const value = e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value;
    setForm((f) => ({ ...f, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await invoke("create_payment", {
        token,
        data: {
          patient_id: Number(form.patient_id),
          amount: parseFloat(form.amount),
          method: form.method,
          is_cnam: form.is_cnam,
          cnam_amount: form.cnam_amount ? parseFloat(form.cnam_amount) : 0,
          notes: form.notes || null,
        },
      });
      toast.success("Paiement enregistré.");
      onSaved();
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-background rounded-lg border border-border shadow-lg w-full max-w-md mx-4">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <h2 className="font-semibold">Nouveau paiement</h2>
          <button onClick={onClose}><X className="w-4 h-4 text-muted-foreground" /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          {/* Patient */}
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Patient *</label>
            <input
              className={inputClass}
              placeholder="Rechercher patient..."
              value={patientSearch || (selectedPatient ? `${selectedPatient.last_name} ${selectedPatient.first_name}` : "")}
              onChange={(e) => { setPatientSearch(e.target.value); setSelectedPatient(null); }}
              required={!form.patient_id}
            />
            {patients.length > 0 && patientSearch && !selectedPatient && (
              <div className="border border-border rounded-md mt-1 bg-background shadow-sm max-h-40 overflow-auto">
                {patients.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => { setSelectedPatient(p); setPatientSearch(""); setPatients([]); }}
                    className="px-3 py-2 text-sm hover:bg-muted cursor-pointer flex items-center justify-between"
                  >
                    <span>{p.last_name} {p.first_name} — {p.ref_number}</span>
                    <StatusBadge status={p.insurance_type} />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Montant (TND) *</label>
              <input type="number" step="0.001" className={inputClass} value={form.amount} onChange={set("amount")} required placeholder="0.000" />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Méthode</label>
              <select className={inputClass} value={form.method} onChange={set("method")}>
                <option value="cash">Espèces</option>
                <option value="card">Carte</option>
                <option value="check">Chèque</option>
                <option value="transfer">Virement</option>
              </select>
            </div>
          </div>

          {/* CNAM fields — uniquement pour tiers-payant médecin-famille */}
          {selectedPatient?.insurance_type === "cnam_famille" && (
            <>
              <div className="flex items-center gap-2 p-2 bg-blue-50 dark:bg-blue-950/30 rounded border border-blue-200 dark:border-blue-800">
                <input type="checkbox" id="is_cnam" checked={form.is_cnam} readOnly className="rounded cursor-default" />
                <label htmlFor="is_cnam" className="text-sm font-medium text-blue-700 dark:text-blue-300">
                  Tiers-payant CNAM (régime médecin-famille)
                </label>
              </div>
              <div className="space-y-2">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Part CNAM (TND)</label>
                  <input type="number" step="0.001" className={inputClass} value={form.cnam_amount} onChange={set("cnam_amount")} placeholder="0.000" />
                </div>
                {form.amount && form.cnam_amount && (
                  <p className="text-xs text-muted-foreground bg-muted/50 px-2 py-1 rounded">
                    Patient paie : <strong>{(parseFloat(form.amount) - parseFloat(form.cnam_amount)).toFixed(3)} TND</strong> (ticket modérateur + dépassement d'honoraires)
                  </p>
                )}
              </div>
            </>
          )}

          {selectedPatient?.insurance_type === "cnam_remboursement" && (
            <p className="text-xs bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 px-2 py-1.5 rounded">
              Régime remboursement — le patient paie la totalité au cabinet, puis se fait rembourser directement par la CNAM.
            </p>
          )}

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Notes</label>
            <input className={inputClass} value={form.notes} onChange={set("notes")} />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm border border-border rounded-md hover:bg-muted">
              Annuler
            </button>
            <button
              type="submit"
              disabled={loading || !form.patient_id || !form.amount}
              className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
            >
              {loading ? "..." : "Enregistrer"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
function PaymentEditDialog({
  payment,
  onClose,
  onSaved,
}: {
  payment: Payment;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { token } = useAuth();
  const [loading, setLoading] = useState(false);
  const [refunding, setRefunding] = useState(false);

  // Locked = paid, refunded, or cancelled — only pending can be edited
  const isLocked = payment.status === "paid" || payment.status === "refunded" || payment.status === "cancelled";
  // Can refund = paid + appointment not yet completed
  const canRefund = payment.status === "paid";

  const [form, setForm] = useState({
    amount: payment.amount.toString(),
    method: payment.method as PaymentMethod,
    status: payment.status as PaymentStatus,
    is_cnam: payment.is_cnam,
    cnam_amount: payment.cnam_amount.toString(),
    notes: payment.notes ?? "",
  });

  const set = (field: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const value = e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value;
    setForm((f) => ({ ...f, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked) return;
    setLoading(true);
    try {
      await invoke("update_payment", {
        token,
        id: payment.id,
        data: {
          amount: parseFloat(form.amount),
          method: form.method,
          status: form.status,
          is_cnam: form.is_cnam,
          cnam_amount: form.cnam_amount ? parseFloat(form.cnam_amount) : 0,
          notes: form.notes || null,
        },
      });
      toast.success("Paiement modifié.");
      onSaved();
    } catch (err) {
      toast.error(String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleRefund = async () => {
    setRefunding(true);
    try {
      await invoke("refund_payment", { token, id: payment.id });
      toast.success("Paiement remboursé.");
      onSaved();
    } catch (err) {
      toast.error(String(err));
    } finally {
      setRefunding(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-background rounded-lg border border-border shadow-lg w-full max-w-md mx-4">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div>
            <h2 className="font-semibold">
              {isLocked ? "Détails du paiement" : "Modifier le paiement"}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {payment.patient_name ?? `Patient #${payment.patient_id}`} — {formatDate(payment.paid_at.slice(0, 10))}
            </p>
          </div>
          <button onClick={onClose}><X className="w-4 h-4 text-muted-foreground" /></button>
        </div>

        {isLocked && (
          <div className={`mx-4 mt-4 px-3 py-2 rounded-md text-xs ${
            payment.status === "paid" ? "bg-green-50 text-green-700 border border-green-200" :
            payment.status === "refunded" ? "bg-orange-50 text-orange-700 border border-orange-200" :
            "bg-red-50 text-red-700 border border-red-200"
          }`}>
            {payment.status === "paid" && "Ce paiement est encaissé et verrouillé. Seul un remboursement est possible si la consultation n'a pas eu lieu."}
            {payment.status === "refunded" && "Ce paiement a été remboursé au patient."}
            {payment.status === "cancelled" && "Ce paiement a été annulé."}
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Montant (TND) *</label>
              <input type="number" step="0.001" className={inputClass} value={form.amount} onChange={set("amount")} required disabled={isLocked} />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Méthode</label>
              <select className={inputClass} value={form.method} onChange={set("method")} disabled={isLocked}>
                <option value="cash">Espèces</option>
                <option value="card">Carte</option>
                <option value="check">Chèque</option>
                <option value="transfer">Virement</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Statut</label>
            {isLocked ? (
              <div className="px-3 py-1.5 border border-border rounded-md bg-muted/50 text-sm">
                <StatusBadge status={payment.status} />
              </div>
            ) : (
              <select className={inputClass} value={form.status} onChange={set("status")}>
                <option value="paid">Payé</option>
                <option value="pending">En attente</option>
                <option value="cancelled">Annulé</option>
              </select>
            )}
          </div>

          {!isLocked && (
            <div className="flex items-center gap-2">
              <input type="checkbox" id="edit_is_cnam" checked={form.is_cnam} onChange={set("is_cnam")} className="rounded" />
              <label htmlFor="edit_is_cnam" className="text-sm">Prise en charge CNAM</label>
            </div>
          )}

          {isLocked && payment.is_cnam && (
            <div className="flex items-center gap-2 text-sm text-blue-700">
              <ShieldCheck className="w-3.5 h-3.5" />
              Prise en charge CNAM — Part CNAM : {formatTND(payment.cnam_amount)}
            </div>
          )}

          {!isLocked && form.is_cnam && (
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Part CNAM (TND)</label>
              <input type="number" step="0.001" className={inputClass} value={form.cnam_amount} onChange={set("cnam_amount")} placeholder="0.000" />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Notes</label>
            <input className={inputClass} value={form.notes} onChange={set("notes")} disabled={isLocked} />
          </div>

          <div className="flex justify-between gap-2 pt-2 border-t border-border">
            <div>
              {canRefund && (
                <button
                  type="button"
                  onClick={handleRefund}
                  disabled={refunding}
                  className="px-4 py-2 text-sm text-orange-700 border border-orange-300 rounded-md hover:bg-orange-50 disabled:opacity-50"
                >
                  {refunding ? "..." : "Rembourser"}
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="px-4 py-2 text-sm border border-border rounded-md hover:bg-muted">
                Fermer
              </button>
              {!isLocked && (
                <button
                  type="submit"
                  disabled={loading || !form.amount}
                  className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
                >
                  {loading ? "..." : "Enregistrer"}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

const inputClass =
  "w-full px-3 py-1.5 border border-border rounded-md bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary";
