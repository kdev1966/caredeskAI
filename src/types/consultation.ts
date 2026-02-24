export interface Consultation {
  id: number;
  patient_id: number;
  doctor_id: number;
  appointment_id: number | null;
  diagnosis: string | null;
  prescription: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  patient_name?: string | null;
}

export interface CreateConsultation {
  patient_id: number;
  doctor_id: number;
  appointment_id?: number;
  diagnosis?: string;
  prescription?: string;
  notes?: string;
}

export interface PrescriptionTemplate {
  id: number;
  name: string;
  content: string;
  doctor_id: number;
  created_at: string;
}

export interface CreatePrescriptionTemplate {
  name: string;
  content: string;
  doctor_id: number;
}
