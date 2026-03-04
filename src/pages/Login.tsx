import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useAuth } from "@/contexts/AuthContext";
import { useNetwork } from "@/contexts/NetworkContext";
import { IS_PRO, EDITION_NAME } from "@/lib/edition";
import { Lock, User, AlertCircle, Loader2, Wifi, WifiOff } from "lucide-react";

export default function Login() {
  const { login } = useAuth();
  const { isClientMode, serverBaseUrl, reloadConfig } = useNetwork();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  // Emergency reset: switch back to standalone mode
  const resetToLocal = async () => {
    setResetting(true);
    try {
      await invoke("save_network_config", {
        config: { mode: "standalone", server_ip: "", server_port: 9876 },
      });
      await reloadConfig();
      setError("");
    } catch (err) {
      setError(String(err));
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="flex items-center justify-center min-h-screen bg-muted">
      <div className="w-full max-w-md p-8 bg-background rounded-lg border border-border shadow-sm">
        <div className="text-center mb-8">
          <img src={IS_PRO ? "/logo-pro.png" : "/logo-lite.png"} alt={EDITION_NAME} className="h-36 mx-auto mb-3 object-contain" />
          <p className="text-muted-foreground mt-1">Gestion de Cabinet Médical</p>
        </div>

        {/* Client mode indicator (Pro only) */}
        {IS_PRO && isClientMode && (
          <div className="flex items-center gap-2 px-3 py-2 mb-4 rounded-md bg-green-50 border border-green-200 text-xs text-green-700">
            <Wifi className="w-3.5 h-3.5 shrink-0" />
            <span className="flex-1">
              Mode client — connecté à <strong>{serverBaseUrl.replace("http://", "")}</strong>
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="flex items-center gap-2 p-3 rounded-md bg-destructive/10 text-destructive text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="username" className="block text-sm font-medium mb-1">
              Nom d'utilisateur
            </label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                id="username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary"
                placeholder="admin"
                required
                autoFocus
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium mb-1">
              Mot de passe
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary"
                placeholder="••••••••"
                required
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2 px-4 bg-primary text-primary-foreground rounded-md font-medium hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Connexion...
              </>
            ) : (
              "Se connecter"
            )}
          </button>
        </form>

        {/* Emergency fallback: reset to local mode if client mode blocks login (Pro only) */}
        {IS_PRO && isClientMode && (
          <div className="mt-5 pt-4 border-t border-border">
            <p className="text-xs text-muted-foreground text-center mb-2">
              Impossible de joindre le serveur ?
            </p>
            <button
              onClick={resetToLocal}
              disabled={resetting}
              className="w-full flex items-center justify-center gap-2 py-1.5 px-3 text-xs text-muted-foreground border border-border rounded-md hover:bg-muted disabled:opacity-50"
            >
              <WifiOff className="w-3.5 h-3.5" />
              {resetting ? "Basculement..." : "Passer en mode local (autonome)"}
            </button>
          </div>
        )}

        <p className="text-center text-xs text-muted-foreground mt-6">
          {EDITION_NAME} v0.1.0
        </p>
      </div>
    </div>
  );
}
