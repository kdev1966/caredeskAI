export type PaymentMethod = "cash" | "card" | "check" | "transfer";
export type PaymentStatus = "paid" | "pending" | "cancelled" | "refunded";

export interface Payment {
  id: number;
  patient_id: number;
  consultation_id: number | null;
  amount: number;
  method: PaymentMethod;
  is_cnam: boolean;
  cnam_amount: number;
  status: PaymentStatus;
  notes: string | null;
  paid_at: string;
  created_at: string;
  appointment_id: number | null;
  patient_name: string | null;
  cnam_paid_at: string | null;
}

export interface CreatePayment {
  patient_id: number;
  consultation_id?: number;
  appointment_id?: number;
  amount: number;
  method?: PaymentMethod;
  status?: PaymentStatus;
  is_cnam?: boolean;
  cnam_amount?: number;
  notes?: string;
}

export interface UpdatePayment {
  amount: number;
  method: PaymentMethod;
  status: PaymentStatus;
  is_cnam: boolean;
  cnam_amount: number;
  notes?: string | null;
}

export interface MonthlyReportLine {
  date: string | null;
  patient_name: string | null;
  amount: number;
  method: string;
  is_cnam: boolean;
  cnam_amount: number;
  patient_share: number;
  status: string;
  notes: string | null;
}

export interface CnamReportLine {
  date: string | null;
  patient_name: string | null;
  amount: number;
  cnam_amount: number;
  patient_share: number;
  status: string;
  method: string;
}
