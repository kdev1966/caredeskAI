export interface Consultation {
  id: number;
  patient_id: number;
  doctor_id: number;
  appointment_id: number | null;
  diagnosis: string | null;
  code_diagnostic: string | null;
  prescription: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  blood_pressure: string | null;
  weight: number | null;
  temperature: number | null;
  heart_rate: number | null;
  patient_name?: string | null;
}

export interface CreateConsultation {
  patient_id: number;
  doctor_id: number;
  appointment_id?: number;
  diagnosis?: string;
  code_diagnostic?: string;
  prescription?: string;
  notes?: string;
  blood_pressure?: string;
  weight?: number;
  temperature?: number;
  heart_rate?: number;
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
