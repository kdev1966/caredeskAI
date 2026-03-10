import type { InsuranceType } from "./patient";

export type AppointmentType = "consultation" | "control" | "follow_up" | "emergency";
export type AppointmentStatus = "pending" | "confirmed" | "arrived" | "in_progress" | "cancelled" | "completed" | "no_show";

export interface Appointment {
  id: number;
  patient_id: number;
  doctor_id: number;
  date: string;
  start_time: string;
  end_time: string;
  type: AppointmentType;
  status: AppointmentStatus;
  fee: number;
  reason: string | null;
  notes: string | null;
  arrived_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  patient_name: string | null;
  insurance_type: InsuranceType | null;
}

export interface CreateAppointment {
  patient_id: number;
  doctor_id: number;
  date: string;
  start_time: string;
  end_time: string;
  appointment_type?: AppointmentType;
  fee?: number;
  reason?: string;
  notes?: string;
}

export interface UpdateAppointment {
  patient_id?: number;
  doctor_id?: number;
  date?: string;
  start_time?: string;
  end_time?: string;
  appointment_type?: AppointmentType;
  status?: AppointmentStatus;
  fee?: number;
  reason?: string;
  notes?: string;
}

export interface DoctorSchedule {
  id: number;
  doctor_id: number;
  day_of_week: number;
  start_time: string;
  end_time: string;
  is_working: boolean;
  is_afternoon: boolean;
  start_time2: string | null;
  end_time2: string | null;
}

export interface DoctorAbsence {
  id: number;
  doctor_id: number;
  date_from: string;
  date_to: string;
  reason: string | null;
}

export interface AppointmentReason {
  id: number;
  label: string;
  sort_order: number;
}

export interface RecurringResult {
  created: Appointment[];
  conflicts: string[];
}

export interface AppointmentFilters {
  date?: string;
  date_from?: string;
  date_to?: string;
  status?: AppointmentStatus;
  doctor_id?: number;
  patient_id?: number;
  insurance_type?: InsuranceType;
  page?: number;
  per_page?: number;
}

/** Map of status → Tailwind color class for calendar display */
export const APPOINTMENT_STATUS_COLORS: Record<AppointmentStatus, string> = {
  pending: "bg-yellow-100 text-yellow-800 border-yellow-300",
  confirmed: "bg-blue-100 text-blue-800 border-blue-300",
  arrived: "bg-orange-100 text-orange-800 border-orange-300",
  in_progress: "bg-purple-100 text-purple-800 border-purple-300",
  completed: "bg-green-100 text-green-800 border-green-300",
  cancelled: "bg-red-100 text-red-800 border-red-300",
  no_show: "bg-gray-100 text-gray-600 border-gray-300",
};

export const APPOINTMENT_TYPE_DURATIONS: Record<AppointmentType, number> = {
  consultation: 30,
  control: 15,
  follow_up: 20,
  emergency: 30,
};
