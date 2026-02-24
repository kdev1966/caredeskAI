export interface CabinetSettings {
  id: number;
  cabinet_name: string;
  address: string | null;
  phone: string | null;
  doctor_name: string | null;
  doctor_specialty: string | null;
  doctor_order_number: string | null;
  logo_path: string | null;
  consultation_fee: number;
  cnam_consultation_fee: number;
  created_at: string;
  updated_at: string;
}

export interface UpdateCabinetSettings {
  cabinet_name?: string;
  address?: string;
  phone?: string;
  doctor_name?: string;
  doctor_specialty?: string;
  doctor_order_number?: string;
  logo_path?: string;
  consultation_fee?: number;
  cnam_consultation_fee?: number;
}
