import type { AppointmentStatus } from "@/types/appointment";
import type { PaymentStatus } from "@/types/payment";
import type { InsuranceType } from "@/types/patient";

const statusStyles: Record<string, string> = {
  // Appointment statuses
  pending: "bg-yellow-100 text-yellow-800",
  confirmed: "bg-blue-100 text-blue-800",
  arrived: "bg-orange-100 text-orange-800",
  in_progress: "bg-purple-100 text-purple-800",
  completed: "bg-green-100 text-green-800",
  cancelled: "bg-red-100 text-red-800",
  no_show: "bg-gray-100 text-gray-600",
  // Payment statuses
  paid: "bg-green-100 text-green-800",
  refunded: "bg-orange-100 text-orange-800",
  // Insurance
  private: "bg-gray-100 text-gray-700",
  cnam_general: "bg-teal-100 text-teal-700",
  cnam_public: "bg-blue-100 text-blue-700",
  cnam_famille: "bg-yellow-100 text-yellow-800",
  cnam_remboursement: "bg-purple-100 text-purple-700",
};

const statusLabels: Record<string, string> = {
  pending: "En attente",
  confirmed: "Confirmé",
  arrived: "Arrivé",
  in_progress: "En consultation",
  completed: "Terminé",
  cancelled: "Annulé",
  no_show: "Absent",
  paid: "Payé",
  refunded: "Remboursé",
  private: "Privé",
  cnam_general: "Avec CNAM",
  cnam_public: "Filière Publique",
  cnam_famille: "Médecin de Famille",
  cnam_remboursement: "Remboursement",
};

interface StatusBadgeProps {
  status: AppointmentStatus | PaymentStatus | InsuranceType | string;
  className?: string;
}

export function StatusBadge({ status, className = "" }: StatusBadgeProps) {
  const style = statusStyles[status] ?? "bg-gray-100 text-gray-700";
  const label = statusLabels[status] ?? status;

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${style} ${className}`}
    >
      {label}
    </span>
  );
}
