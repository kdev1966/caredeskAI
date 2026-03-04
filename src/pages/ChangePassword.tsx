import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useAuth } from "@/contexts/AuthContext";
import { useNetwork } from "@/contexts/NetworkContext";
import { IS_PRO } from "@/lib/edition";
import { Lock, AlertCircle, Loader2, CheckCircle, Wifi, ChevronDown, ChevronUp } from "lucide-react";
import type { NetworkConfig } from "@/types/network";

export default function ChangePassword() {
  const { changePassword, logout } = useAuth();
  const { reloadConfig, isClientMode } = useNetwork();

  // Password form state
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Network config state
  const [showNetwork, setShowNetwork] = useState(false);
  const [netConfig, setNetConfig] = useState<NetworkConfig>({
    mode: "standalone",
    server_ip: "",
    server_port: 9876,
  });
  const [netSaving, setNetSaving] = useState(false);
  const [netSaved, setNetSaved] = useState(false);
  const [netError, setNetError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<boolean | null>(null);

  // Load current network config on mount (Pro only)
  useEffect(() => {
    if (!IS_PRO) return;
    invoke<NetworkConfig>("get_network_config")
      .then(setNetConfig)
      .catch((err) => { console.error(err); });
  }, []);

  const saveNetConfig = async () => {
    setNetSaving(true);
    setNetError(null);
    setNetSaved(false);
    try {
      await invoke("save_network_config", { config: netConfig });
      await reloadConfig();
      setNetSaved(true);
    } catch (e) {
      setNetError(String(e));
    } finally {
      setNetSaving(false);
    }
  };

  const testConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const url = `http://${netConfig.server_ip}:${netConfig.server_port}`;
      const ok = await invoke<boolean>("test_server_connection", { baseUrl: url });
      setTestResult(ok);
    } catch {
      setTestResult(false);
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (newPassword !== confirmPassword) {
      setError("Les mots de passe ne correspondent pas.");
      return;
    }
    if (newPassword.length < 8) {
      setError("Le mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    if (!/[A-Z]/.test(newPassword)) {
      setError("Le mot de passe doit contenir au moins une majuscule.");
      return;
    }
    if (!/[0-9]/.test(newPassword)) {
      setError("Le mot de passe doit contenir au moins un chiffre.");
      return;
    }

    setLoading(true);
    try {
      await changePassword(oldPassword, newPassword);
      // If client mode was configured, logout so they login with server credentials
      if (isClientMode || netConfig.mode === "client") {
        await logout();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex items-center justify-center min-h-screen bg-muted">
      <div className="w-full max-w-md bg-background rounded-lg border border-border shadow-sm overflow-hidden">

        {/* Network config section (collapsible) — Pro only */}
        {IS_PRO && <div className="border-b border-border">
          <button
            type="button"
            onClick={() => setShowNetwork((v) => !v)}
            className="w-full flex items-center justify-between px-6 py-3 text-sm text-muted-foreground hover:bg-muted/50 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Wifi className="w-4 h-4" />
              Configuration réseau
              {netConfig.mode !== "standalone" && (
                <span className="text-xs px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">
                  {netConfig.mode === "client" ? "Client" : "Serveur"}
                </span>
              )}
            </span>
            {showNetwork ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showNetwork && (
            <div className="px-6 pb-4 space-y-3">
              <p className="text-xs text-muted-foreground">
                Configurez le mode réseau avant de changer le mot de passe.
              </p>

              {/* Mode selector */}
              <div className="space-y-1.5">
                {(["standalone", "server", "client"] as const).map((mode) => (
                  <label key={mode} className="flex items-center gap-2 cursor-pointer text-sm">
                    <input
                      type="radio"
                      name="net-mode"
                      value={mode}
                      checked={netConfig.mode === mode}
                      onChange={() => { setNetConfig((c) => ({ ...c, mode })); setNetSaved(false); setTestResult(null); }}
                    />
                    <span>
                      {mode === "standalone" && "Autonome (local)"}
                      {mode === "server" && "Serveur (PC Secrétaire)"}
                      {mode === "client" && "Client (PC Médecin)"}
                    </span>
                  </label>
                ))}
              </div>

              {/* Client IP + port */}
              {netConfig.mode === "client" && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs text-muted-foreground mb-1">IP du serveur</label>
                    <input
                      value={netConfig.server_ip}
                      onChange={(e) => { setNetConfig((c) => ({ ...c, server_ip: e.target.value })); setNetSaved(false); setTestResult(null); }}
                      placeholder="192.168.1.x"
                      className="w-full border border-border rounded px-2 py-1 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-muted-foreground mb-1">Port</label>
                    <input
                      type="number"
                      value={netConfig.server_port}
                      onChange={(e) => { setNetConfig((c) => ({ ...c, server_port: Number(e.target.value) })); setNetSaved(false); }}
                      className="w-full border border-border rounded px-2 py-1 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>
              )}

              {/* Test + Save */}
              <div className="flex items-center gap-2">
                {netConfig.mode === "client" && (
                  <button
                    type="button"
                    onClick={testConnection}
                    disabled={testing || !netConfig.server_ip}
                    className="px-2.5 py-1.5 text-xs border border-border rounded hover:bg-muted disabled:opacity-50"
                  >
                    {testing ? "Test..." : "Tester"}
                  </button>
                )}
                {testResult !== null && (
                  <span className={`text-xs ${testResult ? "text-green-600" : "text-red-600"}`}>
                    {testResult ? "✓ Serveur joignable" : "✗ Serveur inaccessible"}
                  </span>
                )}
                <button
                  type="button"
                  onClick={saveNetConfig}
                  disabled={netSaving}
                  className="ml-auto px-3 py-1.5 text-xs bg-primary text-primary-foreground rounded hover:opacity-90 disabled:opacity-50"
                >
                  {netSaving ? "..." : netSaved ? "✓ Enregistré" : "Enregistrer"}
                </button>
              </div>

              {netError && (
                <p className="text-xs text-destructive">{netError}</p>
              )}

              {netSaved && netConfig.mode === "client" && (
                <p className="text-xs text-blue-600">
                  Mode client configuré. Après avoir changé le mot de passe, vous serez déconnecté pour vous reconnecter avec le compte du serveur.
                </p>
              )}
            </div>
          )}
        </div>}

        {/* Password change form */}
        <div className="p-8">
          <div className="text-center mb-6">
            <div className="mx-auto w-12 h-12 bg-primary/10 rounded-full flex items-center justify-center mb-3">
              <Lock className="w-6 h-6 text-primary" />
            </div>
            <h2 className="text-xl font-bold">Changement de mot de passe requis</h2>
            <p className="text-muted-foreground text-sm mt-1">
              Vous devez changer votre mot de passe par défaut avant de continuer.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="flex items-center gap-2 p-3 rounded-md bg-destructive/10 text-destructive text-sm">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label htmlFor="old-password" className="block text-sm font-medium mb-1">
                Mot de passe actuel
              </label>
              <input
                id="old-password"
                type="password"
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                className="w-full px-4 py-2 border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary"
                required
                autoFocus
              />
            </div>

            <div>
              <label htmlFor="new-password" className="block text-sm font-medium mb-1">
                Nouveau mot de passe
              </label>
              <input
                id="new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-4 py-2 border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary"
                required
              />
            </div>

            <div>
              <label htmlFor="confirm-password" className="block text-sm font-medium mb-1">
                Confirmer le nouveau mot de passe
              </label>
              <input
                id="confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-4 py-2 border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary"
                required
              />
            </div>

            <div className="text-xs text-muted-foreground space-y-1">
              <div className="flex items-center gap-1">
                <CheckCircle className={`w-3 h-3 ${newPassword.length >= 8 ? "text-green-500" : "text-muted-foreground"}`} />
                <span>Minimum 8 caractères</span>
              </div>
              <div className="flex items-center gap-1">
                <CheckCircle className={`w-3 h-3 ${/[A-Z]/.test(newPassword) ? "text-green-500" : "text-muted-foreground"}`} />
                <span>Au moins une majuscule</span>
              </div>
              <div className="flex items-center gap-1">
                <CheckCircle className={`w-3 h-3 ${/[0-9]/.test(newPassword) ? "text-green-500" : "text-muted-foreground"}`} />
                <span>Au moins un chiffre</span>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={logout}
                className="flex-1 py-2 px-4 border border-border rounded-md font-medium hover:bg-muted"
              >
                Déconnexion
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 py-2 px-4 bg-primary text-primary-foreground rounded-md font-medium hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Confirmer"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
