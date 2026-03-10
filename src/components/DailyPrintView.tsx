import { Printer } from "lucide-react";
import { formatTime } from "@/lib/format";
import type { Appointment } from "@/types/appointment";

export const STATUS_LABEL: Record<string, string> = {
  pending: "En attente",
  confirmed: "Confirmé",
  arrived: "Arrivé",
  in_progress: "En consultation",
  completed: "Terminé",
  cancelled: "Annulé",
  no_show: "Absent",
};

export const TYPE_LABEL: Record<string, string> = {
  consultation: "Consultation",
  control: "Contrôle",
  follow_up: "Suivi",
  emergency: "Urgence",
};

export function DailyPrintView({
  date,
  appointments,
  onClose,
}: {
  date: Date;
  appointments: Appointment[];
  onClose: () => void;
}) {
  const sorted = [...appointments]
    .filter((a) => a.status !== "cancelled")
    .sort((a, b) => a.start_time.localeCompare(b.start_time));

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white">
      {/* Screen-only toolbar */}
      <div className="flex items-center justify-between p-3 border-b border-gray-200 print:hidden">
        <h2 className="font-semibold text-sm">Aperçu impression</h2>
        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs border border-gray-300 rounded-md hover:bg-gray-100"
          >
            Fermer
          </button>
          <button
            onClick={() => window.print()}
            className="flex items-center gap-1 px-3 py-1.5 text-xs bg-primary text-white rounded-md hover:bg-primary/90"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimer
          </button>
        </div>
      </div>

      {/* Printable content */}
      <div className="flex-1 overflow-auto p-8 print:p-0 print:overflow-visible">
        <div className="max-w-3xl mx-auto print:max-w-none">
          <h1 className="text-lg font-bold mb-1">
            Planning du{" "}
            {date.toLocaleDateString("fr-TN", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </h1>
          <p className="text-xs text-gray-500 mb-4">{sorted.length} rendez-vous</p>

          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b-2 border-gray-800 text-left text-xs uppercase text-gray-600">
                <th className="py-2 pr-3 w-16">Heure</th>
                <th className="py-2 pr-3">Patient</th>
                <th className="py-2 pr-3 w-28">Type</th>
                <th className="py-2 pr-3">Motif</th>
                <th className="py-2 pr-3 w-24">Statut</th>
                <th className="py-2 w-20 text-right">Honoraires</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((a) => (
                <tr key={a.id} className="border-b border-gray-200">
                  <td className="py-2 pr-3 font-mono text-xs whitespace-nowrap">
                    {formatTime(a.start_time)} – {formatTime(a.end_time)}
                  </td>
                  <td className="py-2 pr-3 font-medium">
                    {a.patient_name ?? `Patient #${a.patient_id}`}
                  </td>
                  <td className="py-2 pr-3 text-xs">{TYPE_LABEL[a.type] ?? a.type}</td>
                  <td className="py-2 pr-3 text-xs text-gray-600">{a.reason ?? "—"}</td>
                  <td className="py-2 pr-3 text-xs">{STATUS_LABEL[a.status] ?? a.status}</td>
                  <td className="py-2 text-right text-xs font-mono">
                    {a.fee > 0 ? `${a.fee.toFixed(3)} TND` : "—"}
                  </td>
                </tr>
              ))}
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-gray-400">
                    Aucun rendez-vous pour cette journée
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          {sorted.length > 0 && (
            <div className="mt-4 pt-3 border-t border-gray-300 flex justify-between text-xs text-gray-600">
              <span>{sorted.filter((a) => a.status === "completed").length} terminé(s)</span>
              <span>
                Total honoraires :{" "}
                <strong className="text-gray-900">
                  {sorted
                    .reduce((sum, a) => sum + (a.status !== "no_show" ? a.fee : 0), 0)
                    .toFixed(3)}{" "}
                  TND
                </strong>
              </span>
            </div>
          )}

          <p className="mt-8 text-[10px] text-gray-400 print:mt-12">
            Imprimé le {new Date().toLocaleDateString("fr-TN")} à{" "}
            {new Date().toLocaleTimeString("fr-TN", { hour: "2-digit", minute: "2-digit" })}
          </p>
        </div>
      </div>
    </div>
  );
}
