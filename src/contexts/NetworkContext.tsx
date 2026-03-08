import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { IS_PRO } from "@/lib/edition";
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
    if (!IS_PRO) return; // Lite: no network commands, stay standalone
    try {
      const cfg = await invoke<NetworkConfig>("get_network_config");
      setConfig(cfg);
    } catch {
      // On error, default to standalone mode (config stays null)
    }
  }, []);

  useEffect(() => {
    // Load network config on mount — setState via loadConfig is intentional
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadConfig();
  }, [loadConfig]);

  const isClientMode = config?.mode === "client";
  const isServerMode = config?.mode === "server";
  const serverBaseUrl = isClientMode
    ? `http://${config!.server_ip}:${config!.server_port}`
    : "";

  const apiFetch: ApiFetch = useMemo(() => {
    const fn = async <T = unknown>(path: string, token?: string | null, options: RequestInit = {}): Promise<T> => {
      const url = `${serverBaseUrl}${path}`;
      const method = (options.method || "GET").toUpperCase();
      const body = options.body != null ? String(options.body) : null;
      const resultStr = await invoke<string>("proxy_request", {
        method,
        url,
        body,
        token: token ?? null,
      });
      if (!resultStr) return undefined as T;
      return JSON.parse(resultStr) as T;
    };
    return fn;
  }, [serverBaseUrl]);

  return (
    <NetworkContext.Provider value={{ isClientMode, isServerMode, serverBaseUrl, apiFetch, reloadConfig: loadConfig }}>
      {children}
    </NetworkContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useNetwork(): NetworkContextType {
  const ctx = useContext(NetworkContext);
  if (!ctx) throw new Error("useNetwork must be used within NetworkProvider");
  return ctx;
}
