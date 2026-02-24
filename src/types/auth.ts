export interface SessionUser {
  id: number;
  username: string;
  full_name: string;
  role: "admin" | "secretary" | "doctor";
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface LoginResponse {
  token: string;
  user: SessionUser;
  must_change_password: boolean;
}

export interface ChangePasswordRequest {
  token: string;
  old_password: string;
  new_password: string;
}
