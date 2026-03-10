export type InsuranceType = "private" | "cnam_general" | "cnam_public" | "cnam_famille" | "cnam_remboursement";
export type AllergySeverity = "low" | "medium" | "high";

export interface Patient {
  id: number;
  ref_number: string;
  file_number: string | null;
  cin: string | null;
  first_name: string;
  last_name: string;
  first_name_ar: string | null;
  last_name_ar: string | null;
  birth_date: string | null;
  gender: "M" | "F" | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  blood_type: string | null;
  insurance_type: InsuranceType;
  cnam_number: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface PatientWithDetails {
  patient: Patient;
  allergies: PatientAllergy[];
  history: PatientHistory[];
}

export interface CreatePatient {
  file_number?: string;
  cin?: string;
  first_name: string;
  last_name: string;
  first_name_ar?: string;
  last_name_ar?: string;
  birth_date?: string;
  gender?: "M" | "F";
  phone?: string;
  email?: string;
  address?: string;
  blood_type?: string;
  insurance_type?: InsuranceType;
  cnam_number?: string;
}

export interface UpdatePatient {
  file_number?: string;
  cin?: string;
  first_name?: string;
  last_name?: string;
  first_name_ar?: string;
  last_name_ar?: string;
  birth_date?: string;
  gender?: "M" | "F";
  phone?: string;
  email?: string;
  address?: string;
  blood_type?: string;
  insurance_type?: InsuranceType;
  cnam_number?: string;
}

export interface PatientAllergy {
  id: number;
  patient_id: number;
  allergy: string;
  severity: AllergySeverity | null;
  created_at: string;
}

export interface CreateAllergy {
  patient_id: number;
  allergy: string;
  severity?: AllergySeverity;
}

export interface UpdateAllergy {
  allergy?: string;
  severity?: AllergySeverity;
}

export interface PatientHistory {
  id: number;
  patient_id: number;
  condition: string;
  diagnosed_date: string | null;
  notes: string | null;
  created_at: string;
}

export interface CreateHistory {
  patient_id: number;
  condition: string;
  diagnosed_date?: string;
  notes?: string;
}

export interface UpdateHistory {
  condition?: string;
  diagnosed_date?: string;
  notes?: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  per_page: number;
}
