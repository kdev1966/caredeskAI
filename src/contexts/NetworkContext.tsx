import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { NetworkConfig } from "@/types/network";

type ApiFetch = <T = unknown>(path: string, token?: string | null, options?: RequestInit) => Promise<T>;

interface NetworkContextType {
  isClientMode: boolean;
  isServerMode: boolean;
  serverBaseUrl: string;
  apiFetch: ApiFetch;
  reloadConfig: () => Promise<void>;
}

const NetworkContext = createContext<NetworkContextType | null>(null);

export function NetworkProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [config, setConfig] = useState<NetworkConfig | null>(null);

  const loadConfig = useCallback(async () => {
    try {
      const cfg = await invoke<NetworkConfig>("get_network_config");
      setConfig(cfg);
    } catch {
      // On error, default to standalone mode (config stays null)
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const isClientMode = config?.mode === "client";
  const isServerMode = config?.mode === "server";
  const serverBaseUrl = isClientMode
    ? `http://${config!.server_ip}:${config!.server_port}`
    : "";

  const apiFetch: ApiFetch = useMemo(() => {
    const fn = async <T = unknown>(path: string, token?: string | null, options: RequestInit = {}): Promise<T> => {
      const headers: Record<string, string> = {
        ...(options.headers as Record<string, string>),
      };
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }
      if (options.body && !headers["Content-Type"]) {
        headers["Content-Type"] = "application/json";
      }
      const url = `${serverBaseUrl}${path}`;
      const resp = await fetch(url, { ...options, headers });
      if (!resp.ok) {
        const text = await resp.text();
        throw new Error(text || `Erreur HTTP ${resp.status}`);
      }
      return resp.json() as Promise<T>;
    };
    return fn;
  }, [serverBaseUrl]);

  return (
    <NetworkContext.Provider value={{ isClientMode, isServerMode, serverBaseUrl, apiFetch, reloadConfig: loadConfig }}>
      {children}
    </NetworkContext.Provider>
  );
}

export function useNetwork(): NetworkContextType {
  const ctx = useContext(NetworkContext);
  if (!ctx) throw new Error("useNetwork must be used within NetworkProvider");
  return ctx;
}
