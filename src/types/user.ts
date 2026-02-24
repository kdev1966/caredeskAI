export interface User {
  id: number;
  username: string;
  full_name: string;
  role: "admin" | "secretary" | "doctor";
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateUser {
  username: string;
  password: string;
  full_name: string;
  role: "admin" | "secretary" | "doctor";
}

export interface UpdateUser {
  username?: string;
  full_name?: string;
  role?: "admin" | "secretary" | "doctor";
  is_active?: boolean;
}
