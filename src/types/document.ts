export type DocumentType = "prescription" | "certificate" | "lab_result" | "report" | "other";

export interface Document {
  id: number;
  patient_id: number;
  consultation_id: number | null;
  type: DocumentType;
  file_name: string;
  file_path: string;
  created_by: number;
  created_at: string;
  patient_name?: string | null;
}
