import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { Lock, AlertCircle, Loader2, CheckCircle } from "lucide-react";

export default function ChangePassword() {
  const { changePassword, logout } = useAuth();
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex items-center justify-center min-h-screen bg-muted">
      <div className="w-full max-w-md p-8 bg-background rounded-lg border border-border shadow-sm">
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
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                "Confirmer"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
