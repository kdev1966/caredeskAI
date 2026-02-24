export type NetworkMode = "standalone" | "server" | "client";

export interface NetworkConfig {
  mode: NetworkMode;
  server_ip: string;
  server_port: number;
}

export interface ServerStatus {
  running: boolean;
  address: string | null;
}
