import { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNetwork } from "@/contexts/NetworkContext";
import { IS_PRO } from "@/lib/edition";
import type { SessionUser, LoginResponse } from "@/types/auth";

interface AuthState {
  user: SessionUser | null;
  token: string | null;
  mustChangePassword: boolean;
  loading: boolean;
}

interface AuthContextType extends AuthState {
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (oldPassword: string, newPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

const INACTIVITY_TIMEOUT = 25 * 60 * 1000; // 25 min (before server's 30 min)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { isClientMode, apiFetch } = useNetwork();

  const [state, setState] = useState<AuthState>({
    user: null,
    token: null,
    mustChangePassword: false,
    loading: true,
  });
  const inactivityTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSession = useCallback(() => {
    setState({ user: null, token: null, mustChangePassword: false, loading: false });
    if (inactivityTimer.current) {
      clearTimeout(inactivityTimer.current);
      inactivityTimer.current = null;
    }
  }, []);

  const resetInactivityTimer = useCallback(() => {
    if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    if (state.token) {
      inactivityTimer.current = setTimeout(() => {
        clearSession();
      }, INACTIVITY_TIMEOUT);
    }
  }, [state.token, clearSession]);

  // Reset timer on user activity
  useEffect(() => {
    if (!state.token) return;

    const events = ["mousedown", "keydown", "scroll", "touchstart"];
    const handler = () => resetInactivityTimer();
    events.forEach((e) => window.addEventListener(e, handler));
    resetInactivityTimer();

    return () => {
      events.forEach((e) => window.removeEventListener(e, handler));
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    };
  }, [state.token, resetInactivityTimer]);

  // Verify session on mount (token stored in memory only - no persistence)
  useEffect(() => {
    setState((s) => ({ ...s, loading: false }));
  }, []);

  const login = useCallback(
    async (username: string, password: string) => {
      let response: LoginResponse;
      if (isClientMode) {
        response = await apiFetch("/api/auth/login", null, {
          method: "POST",
          body: JSON.stringify({ username, password }),
        });
      } else {
        response = await invoke<LoginResponse>("login", {
          data: { username, password },
        });
      }
      // Lite edition: only secretary role allowed
      if (!IS_PRO && response.user.role !== "secretary") {
        throw new Error("Cette édition est réservée aux secrétaires. Utilisez CareDesk Pro pour les comptes médecin et administrateur.");
      }

      setState({
        user: response.user,
        token: response.token,
        mustChangePassword: response.must_change_password,
        loading: false,
      });
    },
    [isClientMode, apiFetch]
  );

  const logout = useCallback(async () => {
    if (state.token) {
      try {
        if (isClientMode) {
          await apiFetch("/api/auth/logout", state.token, { method: "POST" });
        } else {
          await invoke("logout", { token: state.token });
        }
      } catch {
        // Ignore errors on logout
      }
    }
    clearSession();
  }, [state.token, isClientMode, apiFetch, clearSession]);

  const changePassword = useCallback(
    async (oldPassword: string, newPassword: string) => {
      if (!state.token) throw new Error("Non authentifié");
      // Change password always goes through the local Tauri backend
      // (in client mode, the doctor account exists on the server, so this is a limitation)
      await invoke("change_password", {
        data: {
          token: state.token,
          old_password: oldPassword,
          new_password: newPassword,
        },
      });
      setState((s) => ({ ...s, mustChangePassword: false }));
    },
    [state.token]
  );

  return (
    <AuthContext.Provider value={{ ...state, login, logout, changePassword }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
