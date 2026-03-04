import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useAuth } from "@/contexts/AuthContext";
import type { BackupInfo } from "@/types/backup";

export function BackupsTab() {
  const { user } = useAuth();
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await invoke<BackupInfo[]>("list_backups");
      setBackups(list);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const flash = (text: string, error = false) => {
    setMsg({ text, error });
    setTimeout(() => setMsg(null), 3000);
  };

  const createBackup = async () => {
    setCreating(true);
    try {
      const path = await invoke<string>("create_backup", { userId: user?.id ?? null });
      flash(`Sauvegarde créée : ${path}`);
      load();
    } catch (e) {
      flash(String(e), true);
    } finally {
      setCreating(false);
    }
  };

  const restore = async (filePath: string) => {
    if (!confirm("Restaurer cette sauvegarde ? La base actuelle sera remplacée.")) return;
    setRestoring(filePath);
    try {
      await invoke("restore_backup", { filePath, userId: user?.id ?? null });
      flash("Restauration réussie. Redémarrez l'application.");
    } catch (e) {
      flash(String(e), true);
    } finally {
      setRestoring(null);
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <p className="text-sm text-muted-foreground">
          Sauvegardes automatiques quotidiennes (7 dernières conservées).
        </p>
        <button
          onClick={createBackup}
          disabled={creating}
          className="px-3 py-1.5 bg-primary text-primary-foreground text-sm rounded-md hover:opacity-90 disabled:opacity-50"
        >
          {creating ? "En cours..." : "Créer une sauvegarde"}
        </button>
      </div>

      {msg && (
        <div
          className={`mb-3 px-3 py-2 rounded-md text-sm ${
            msg.error
              ? "bg-red-50 text-destructive border border-red-200"
              : "bg-green-50 text-green-800 border border-green-200"
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="border border-border rounded-lg overflow-hidden">
        {loading ? (
          <div className="py-8 text-center text-muted-foreground text-sm">Chargement...</div>
        ) : backups.length === 0 ? (
          <div className="py-8 text-center text-muted-foreground text-sm">Aucune sauvegarde.</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/50 text-muted-foreground text-xs border-b border-border">
                <th className="text-left px-4 py-2.5">Fichier</th>
                <th className="text-left px-4 py-2.5">Date</th>
                <th className="text-left px-4 py-2.5">Taille</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {backups.map((b) => (
                <tr key={b.path} className="border-b border-border last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-2.5 font-mono text-xs">{b.name}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{b.created_at}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{formatSize(b.size_bytes)}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      onClick={() => restore(b.path)}
                      disabled={restoring === b.path}
                      className="text-xs text-primary hover:underline disabled:opacity-50"
                    >
                      {restoring === b.path ? "..." : "Restaurer"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
