import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useAuth } from "@/contexts/AuthContext";
import { useNetwork } from "@/contexts/NetworkContext";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Pagination } from "@/components/ui/Pagination";
import { ShieldCheck } from "lucide-react";
import { formatDate, formatTND } from "@/lib/format";
import type { Payment } from "@/types/payment";
import type { PaginatedResponse } from "@/types/patient";

const PER_PAGE = 20;

const METHOD_LABELS: Record<string, string> = {
  cash: "Espèces",
  card: "Carte",
  check: "Chèque",
  transfer: "Virement",
};

export default function DoctorPaymentsPage() {
  const { user, token } = useAuth();
  const { isClientMode, apiFetch } = useNetwork();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [todayTotal, setTodayTotal] = useState(0);
  const [todayCnam, setTodayCnam] = useState(0);
  const [monthTotal, setMonthTotal] = useState(0);

  const [filterDate, setFilterDate] = useState("");
  const [filterStatus, setFilterStatus] = useState("");

  const buildApiUrl = (params: Record<string, string | number | null>) => {
    const qs = new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v !== null && v !== "")
        .map(([k, v]) => [k, String(v)])
    );
    return `/api/payments/doctor?${qs}`;
  };

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const result: PaginatedResponse<Payment> = isClientMode
        ? await apiFetch(
            buildApiUrl({
              doctor_id: user.id,
              page,
              per_page: PER_PAGE,
              filter_date: filterDate || null,
              filter_status: filterStatus || null,
            }),
            token
          )
        : await invoke("list_doctor_payments", {
            doctorId: user.id,
            page,
            perPage: PER_PAGE,
            filterDate: filterDate || null,
            filterMonth: null,
            filterStatus: filterStatus || null,
          });
      setPayments(result.data);
      setTotal(result.total);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [user, token, page, filterDate, filterStatus, isClientMode, apiFetch]);

  const loadStats = useCallback(async () => {
    if (!user) return;
    try {
      const today = new Date().toISOString().slice(0, 10);
      const month = today.slice(0, 7); // YYYY-MM

      const [todayRes, monthRes]: PaginatedResponse<Payment>[] = isClientMode
        ? await Promise.all([
            apiFetch<PaginatedResponse<Payment>>(
              buildApiUrl({ doctor_id: user.id, page: 1, per_page: 9999, filter_date: today, filter_status: "paid" }),
              token
            ),
            apiFetch<PaginatedResponse<Payment>>(
              buildApiUrl({ doctor_id: user.id, page: 1, per_page: 9999, filter_month: month, filter_status: "paid" }),
              token
            ),
          ])
        : await Promise.all([
            invoke<PaginatedResponse<Payment>>("list_doctor_payments", {
              doctorId: user.id, page: 1, perPage: 9999,
              filterDate: today, filterMonth: null, filterStatus: "paid",
            }),
            invoke<PaginatedResponse<Payment>>("list_doctor_payments", {
              doctorId: user.id, page: 1, perPage: 9999,
              filterDate: null, filterMonth: month, filterStatus: "paid",
            }),
          ]);

      setTodayTotal(todayRes.data.reduce((s, p) => s + (p.is_cnam && !p.cnam_paid_at ? p.amount - p.cnam_amount : p.amount), 0));
      setTodayCnam(todayRes.data.filter((p) => p.is_cnam && !p.cnam_paid_at).reduce((s, p) => s + p.cnam_amount, 0));
      setMonthTotal(monthRes.data.reduce((s, p) => s + (p.is_cnam && !p.cnam_paid_at ? p.amount - p.cnam_amount : p.amount), 0));
    } catch (err) {
      console.error(err);
    }
  }, [user, token, isClientMode, apiFetch]);

  useEffect(() => {
    load();
    loadStats();
  }, [load, loadStats]);

  return (
    <div className="p-6">
      <h1 className="text-xl font-bold mb-4">Paiements de mes patients</h1>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 mb-4">
        <div className="bg-background border border-border rounded-lg p-3">
          <p className="text-xs text-muted-foreground">Encaissé aujourd'hui</p>
          <p className="text-lg font-bold text-green-600">{formatTND(todayTotal)}</p>
          {todayCnam > 0 && (
            <p className="text-xs text-amber-600 mt-0.5 flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" />
              CNAM en attente : {formatTND(todayCnam)}
            </p>
          )}
        </div>
        <div className="bg-background border border-border rounded-lg p-3">
          <p className="text-xs text-muted-foreground">Encaissé ce mois-ci</p>
          <p className="text-lg font-bold text-blue-600">{formatTND(monthTotal)}</p>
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
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-muted-foreground">
                    Chargement...
                  </td>
                </tr>
              ) : payments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-muted-foreground">
                    Aucun paiement trouvé.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {p.paid_at ? formatDate(p.paid_at.slice(0, 10)) : "—"}
                    </td>
                    <td className="px-4 py-2.5">
                      {p.patient_name ?? (
                        <span className="text-muted-foreground">#{p.patient_id}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium">
                      {formatTND(p.is_cnam ? p.amount - p.cnam_amount : p.amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-muted-foreground">
                      {p.is_cnam ? formatTND(p.cnam_amount) : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {METHOD_LABELS[p.method] ?? p.method}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={p.status} />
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
