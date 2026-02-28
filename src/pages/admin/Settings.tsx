import { useState, useEffect, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useNetwork } from "@/contexts/NetworkContext";
import { formatDate } from "@/lib/format";
import type { CabinetSettings, UpdateCabinetSettings } from "@/types/cabinet";
import type { User, CreateUser, UpdateUser } from "@/types/user";
import type { BackupInfo } from "@/types/backup";
import type { NetworkConfig, ServerStatus } from "@/types/network";

// ─── Tab type ────────────────────────────────────────────────────────────────

type Tab = "cabinet" | "backups" | "users" | "network";

// ─── Cabinet tab ─────────────────────────────────────────────────────────────

function CabinetTab() {
  const [settings, setSettings] = useState<CabinetSettings | null>(null);
  const [form, setForm] = useState<UpdateCabinetSettings>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    invoke<CabinetSettings>("get_cabinet_settings")
      .then((s) => {
        setSettings(s);
        setForm({
          cabinet_name: s.cabinet_name,
          address: s.address ?? "",
          phone: s.phone ?? "",
          doctor_name: s.doctor_name ?? "",
          doctor_specialty: s.doctor_specialty ?? "",
          doctor_order_number: s.doctor_order_number ?? "",
          consultation_fee: s.consultation_fee,
          cnam_generaliste_fee: s.cnam_generaliste_fee,
          cnam_specialiste_fee: s.cnam_specialiste_fee,
          cnam_ticket_generaliste: s.cnam_ticket_generaliste,
          cnam_ticket_specialiste: s.cnam_ticket_specialiste,
        });
      })
      .catch((err) => { console.error(err); });
    return () => { if (savedTimer.current) clearTimeout(savedTimer.current); };
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await invoke("update_cabinet_settings", { data: form });
      setSaved(true);
      if (savedTimer.current) clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      toast.error("Erreur lors de la sauvegarde");
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  if (!settings) {
    return <div className="py-8 text-center text-muted-foreground text-sm">Chargement...</div>;
  }

  const field = (
    label: string,
    key: keyof UpdateCabinetSettings,
    type: string = "text"
  ) => (
    <div>
      <label className="block text-xs font-medium text-muted-foreground mb-1">{label}</label>
      <input
        type={type}
        value={String(form[key] ?? "")}
        onChange={(e) =>
          setForm((f) => ({
            ...f,
            [key]: type === "number" ? Number(e.target.value) : e.target.value,
          }))
        }
        className="w-full border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
      />
    </div>
  );

  return (
    <div className="space-y-4 max-w-lg">
      {field("Nom du cabinet", "cabinet_name")}
      {field("Adresse", "address")}
      {field("Téléphone", "phone")}
      {field("Nom du médecin", "doctor_name")}
      {field("Spécialité", "doctor_specialty")}
      {field("N° d'ordre", "doctor_order_number")}
      <div className="grid grid-cols-2 gap-3">
        {field("Tarif consultation privé (TND)", "consultation_fee", "number")}
      </div>
      <div className="border-t border-border pt-4">
        <p className="text-xs font-semibold text-muted-foreground mb-3 uppercase tracking-wide">Tarifs CNAM officiels (tiers-payant)</p>
        <div className="grid grid-cols-2 gap-3">
          {field("Tarif conventionnel généraliste (TND)", "cnam_generaliste_fee", "number")}
          {field("Ticket modérateur généraliste (TND)", "cnam_ticket_generaliste", "number")}
          {field("Tarif conventionnel spécialiste (TND)", "cnam_specialiste_fee", "number")}
          {field("Ticket modérateur spécialiste (TND)", "cnam_ticket_specialiste", "number")}
        </div>
        <p className="text-xs text-muted-foreground mt-2">
          Part CNAM = Tarif conventionnel − Ticket modérateur (patient paie le ticket modérateur au cabinet)
        </p>
      </div>
      <button
        onClick={save}
        disabled={saving}
        className="px-4 py-1.5 bg-primary text-primary-foreground text-sm rounded-md hover:opacity-90 disabled:opacity-50"
      >
        {saved ? "Enregistré ✓" : saving ? "Enregistrement..." : "Enregistrer"}
      </button>
    </div>
  );
}

// ─── Backups tab ──────────────────────────────────────────────────────────────

function BackupsTab() {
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

// ─── Users tab ────────────────────────────────────────────────────────────────

const ROLE_LABELS: Record<string, string> = {
  admin: "Administrateur",
  secretary: "Secrétaire",
  doctor: "Médecin",
};

function UsersTab() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke<User[]>("list_users");
      setUsers(result);
    } catch (e) {
      setMsg({ text: String(e), error: true });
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

  const toggleActive = async (u: User) => {
    try {
      await invoke("update_user", {
        id: u.id,
        data: { is_active: !u.is_active } as UpdateUser,
      });
      load();
    } catch (e) {
      flash(String(e), true);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <span className="text-sm text-muted-foreground">{users.length} utilisateur(s)</span>
        <button
          onClick={() => setShowCreate(true)}
          className="px-3 py-1.5 bg-primary text-primary-foreground text-sm rounded-md hover:opacity-90"
        >
          Nouvel utilisateur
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
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/50 text-muted-foreground text-xs border-b border-border">
                <th className="text-left px-4 py-2.5">Nom</th>
                <th className="text-left px-4 py-2.5">Identifiant</th>
                <th className="text-left px-4 py-2.5">Rôle</th>
                <th className="text-left px-4 py-2.5">Statut</th>
                <th className="text-left px-4 py-2.5">Créé le</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-2.5 font-medium">{u.full_name}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                    {u.username}
                  </td>
                  <td className="px-4 py-2.5">{ROLE_LABELS[u.role] ?? u.role}</td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full ${
                        u.is_active
                          ? "bg-green-100 text-green-700"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {u.is_active ? "Actif" : "Inactif"}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground text-xs">
                    {formatDate(u.created_at.split("T")[0])}
                  </td>
                  <td className="px-4 py-2.5 text-right space-x-3">
                    <button
                      onClick={() => setEditId(u.id)}
                      className="text-xs text-primary hover:underline"
                    >
                      Modifier
                    </button>
                    <button
                      onClick={() => toggleActive(u)}
                      className="text-xs text-muted-foreground hover:underline"
                    >
                      {u.is_active ? "Désactiver" : "Activer"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showCreate && (
        <CreateUserModal
          onClose={() => setShowCreate(false)}
          onCreated={() => {
            setShowCreate(false);
            load();
            flash("Utilisateur créé.");
          }}
          onError={(e) => flash(e, true)}
        />
      )}

      {editId !== null && (
        <EditUserModal
          user={users.find((u) => u.id === editId)!}
          onClose={() => setEditId(null)}
          onSaved={() => {
            setEditId(null);
            load();
            flash("Utilisateur mis à jour.");
          }}
          onError={(e) => flash(e, true)}
        />
      )}
    </div>
  );
}

// ─── Create user modal ────────────────────────────────────────────────────────

interface CreateUserModalProps {
  onClose: () => void;
  onCreated: () => void;
  onError: (e: string) => void;
}

function CreateUserModal({ onClose, onCreated, onError }: CreateUserModalProps) {
  const [form, setForm] = useState<CreateUser>({
    username: "",
    password: "",
    full_name: "",
    role: "secretary",
  });
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await invoke("create_user", { data: form });
      onCreated();
    } catch (err) {
      onError(String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-background border border-border rounded-lg p-6 w-full max-w-sm shadow-lg">
        <h3 className="font-semibold mb-4">Nouvel utilisateur</h3>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-xs text-muted-foreground mb-1">Nom complet</label>
            <input
              required
              value={form.full_name}
              onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
              className="w-full border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          <div>
            <label className="block text-xs text-muted-foreground mb-1">Identifiant</label>
            <input
              required
              value={form.username}
              onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
              className="w-full border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          <div>
            <label className="block text-xs text-muted-foreground mb-1">Mot de passe</label>
            <input
              required
              type="password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              className="w-full border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          <div>
            <label className="block text-xs text-muted-foreground mb-1">Rôle</label>
            <select
              value={form.role}
              onChange={(e) =>
                setForm((f) => ({ ...f, role: e.target.value as CreateUser["role"] }))
              }
              className="w-full border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="secretary">Secrétaire</option>
              <option value="doctor">Médecin</option>
              <option value="admin">Administrateur</option>
            </select>
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 border border-border rounded-md px-3 py-1.5 text-sm hover:bg-muted"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm hover:opacity-90 disabled:opacity-50"
            >
              {saving ? "..." : "Créer"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Edit user modal ──────────────────────────────────────────────────────────

interface EditUserModalProps {
  user: User;
  onClose: () => void;
  onSaved: () => void;
  onError: (e: string) => void;
}

function EditUserModal({ user, onClose, onSaved, onError }: EditUserModalProps) {
  const [form, setForm] = useState<UpdateUser>({
    full_name: user.full_name,
    role: user.role,
    is_active: user.is_active,
  });
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await invoke("update_user", { id: user.id, data: form });
      onSaved();
    } catch (err) {
      onError(String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-background border border-border rounded-lg p-6 w-full max-w-sm shadow-lg">
        <h3 className="font-semibold mb-4">Modifier l'utilisateur</h3>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-xs text-muted-foreground mb-1">Nom complet</label>
            <input
              required
              value={form.full_name ?? ""}
              onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
              className="w-full border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          <div>
            <label className="block text-xs text-muted-foreground mb-1">Rôle</label>
            <select
              value={form.role ?? user.role}
              onChange={(e) =>
                setForm((f) => ({ ...f, role: e.target.value as UpdateUser["role"] }))
              }
              className="w-full border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="secretary">Secrétaire</option>
              <option value="doctor">Médecin</option>
              <option value="admin">Administrateur</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="is_active"
              checked={form.is_active ?? true}
              onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
              className="rounded border-border"
            />
            <label htmlFor="is_active" className="text-sm">Compte actif</label>
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 border border-border rounded-md px-3 py-1.5 text-sm hover:bg-muted"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm hover:opacity-90 disabled:opacity-50"
            >
              {saving ? "..." : "Enregistrer"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Network tab ─────────────────────────────────────────────────────────────

function NetworkTab() {
  const { logout } = useAuth();
  const { reloadConfig } = useNetwork();
  const [config, setConfig] = useState<NetworkConfig>({
    mode: "standalone",
    server_ip: "",
    server_port: 9876,
  });
  const [status, setStatus] = useState<ServerStatus>({ running: false, address: null });
  const [localIp, setLocalIp] = useState("...");
  const [saving, setSaving] = useState(false);
  const [savedMode, setSavedMode] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<boolean | null>(null);
  const [serverLoading, setServerLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [cfg, stat, ip] = await Promise.all([
        invoke<NetworkConfig>("get_network_config"),
        invoke<ServerStatus>("get_lan_server_status"),
        invoke<string>("get_local_ip"),
      ]);
      setConfig(cfg);
      setStatus(stat);
      setLocalIp(ip);
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await invoke("save_network_config", { config });
      await reloadConfig(); // update NetworkContext immediately
      setSavedMode(config.mode);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };

  const startServer = async () => {
    setServerLoading(true);
    setError(null);
    try {
      const addr = await invoke<string>("start_lan_server", { port: config.server_port });
      setStatus({ running: true, address: addr });
    } catch (e) {
      setError(String(e));
    } finally {
      setServerLoading(false);
    }
  };

  const stopServer = async () => {
    setServerLoading(true);
    setError(null);
    try {
      await invoke("stop_lan_server");
      setStatus({ running: false, address: null });
    } catch (e) {
      setError(String(e));
    } finally {
      setServerLoading(false);
    }
  };

  const testConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const url = `http://${config.server_ip}:${config.server_port}`;
      const ok = await invoke<boolean>("test_server_connection", { baseUrl: url });
      setTestResult(ok);
    } catch {
      setTestResult(false);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-md px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Mode selector */}
      <div className="bg-background border border-border rounded-lg p-5">
        <h3 className="font-semibold text-sm mb-4">Mode de fonctionnement</h3>
        <div className="space-y-2">
          {(["standalone", "server", "client"] as const).map((mode) => (
            <label key={mode} className="flex items-start gap-3 cursor-pointer">
              <input
                type="radio"
                name="mode"
                value={mode}
                checked={config.mode === mode}
                onChange={() => setConfig((c) => ({ ...c, mode }))}
                className="mt-0.5"
              />
              <div>
                <p className="text-sm font-medium">
                  {mode === "standalone" && "Autonome (un seul poste)"}
                  {mode === "server" && "Serveur (PC Secrétaire)"}
                  {mode === "client" && "Client (PC Médecin)"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {mode === "standalone" && "Mode par défaut — base de données locale, pas de réseau."}
                  {mode === "server" && "Ce PC héberge la base de données et expose l'API pour le PC médecin."}
                  {mode === "client" && "Ce PC se connecte au PC secrétaire via le réseau local."}
                </p>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* Server config (mode = server) */}
      {config.mode === "server" && (
        <div className="bg-background border border-border rounded-lg p-5 space-y-4">
          <h3 className="font-semibold text-sm">Configuration serveur</h3>
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-muted-foreground mb-1">IP locale détectée</p>
              <p className="font-mono font-medium">{localIp}</p>
            </div>
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Port</label>
              <input
                type="number"
                value={config.server_port}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, server_port: Number(e.target.value) }))
                }
                min={1024}
                max={65535}
                className="w-full border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>

          {/* Server status + controls */}
          <div className="flex items-center gap-3 pt-2 border-t border-border">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                status.running ? "text-green-600" : "text-muted-foreground"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  status.running ? "bg-green-500" : "bg-gray-400"
                }`}
              />
              {status.running ? `Actif — ${status.address}` : "Arrêté"}
            </span>
            <div className="ml-auto flex gap-2">
              {!status.running ? (
                <button
                  onClick={startServer}
                  disabled={serverLoading}
                  className="px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-md hover:opacity-90 disabled:opacity-50"
                >
                  {serverLoading ? "Démarrage..." : "Démarrer le serveur"}
                </button>
              ) : (
                <button
                  onClick={stopServer}
                  disabled={serverLoading}
                  className="px-3 py-1.5 text-sm border border-red-300 text-red-600 rounded-md hover:bg-red-50 disabled:opacity-50"
                >
                  {serverLoading ? "Arrêt..." : "Arrêter le serveur"}
                </button>
              )}
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            Communiquer cette adresse au PC médecin :{" "}
            <strong>
              {localIp}:{config.server_port}
            </strong>
          </p>
        </div>
      )}

      {/* Client config (mode = client) */}
      {config.mode === "client" && (
        <div className="bg-background border border-border rounded-lg p-5 space-y-4">
          <h3 className="font-semibold text-sm">Configuration client</h3>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-muted-foreground mb-1">IP du serveur</label>
              <input
                value={config.server_ip}
                onChange={(e) => setConfig((c) => ({ ...c, server_ip: e.target.value }))}
                placeholder="192.168.1.x"
                className="w-full border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Port</label>
              <input
                type="number"
                value={config.server_port}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, server_port: Number(e.target.value) }))
                }
                min={1024}
                max={65535}
                className="w-full border border-border rounded-md px-3 py-1.5 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={testConnection}
              disabled={testing || !config.server_ip}
              className="px-3 py-1.5 text-sm border border-border rounded-md hover:bg-muted disabled:opacity-50"
            >
              {testing ? "Test en cours..." : "Tester la connexion"}
            </button>
            {testResult !== null && (
              <span
                className={`text-xs font-medium ${
                  testResult ? "text-green-600" : "text-red-600"
                }`}
              >
                {testResult ? "✓ Connexion réussie" : "✗ Impossible de joindre le serveur"}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Save button */}
      <div className="flex justify-end">
        <button
          onClick={save}
          disabled={saving}
          className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm hover:opacity-90 disabled:opacity-50"
        >
          {saving ? "Enregistrement..." : "Enregistrer la configuration"}
        </button>
      </div>

      {/* Post-save: prompt logout to apply new mode */}
      {savedMode !== null && (
        <div className="bg-amber-50 border border-amber-200 rounded-md px-4 py-3 text-sm text-amber-800 flex items-center justify-between gap-4">
          <span>
            Configuration enregistrée en mode <strong>
              {savedMode === "client" ? "Client" : savedMode === "server" ? "Serveur" : "Autonome"}
            </strong>.
            Déconnectez-vous pour appliquer le nouveau mode réseau.
          </span>
          <button
            onClick={logout}
            className="shrink-0 px-3 py-1.5 bg-amber-600 text-white rounded-md text-xs hover:bg-amber-700"
          >
            Se déconnecter
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Main Settings page ───────────────────────────────────────────────────────

export default function SettingsPage() {
  const [tab, setTab] = useState<Tab>("cabinet");

  const tabs: { key: Tab; label: string }[] = [
    { key: "cabinet", label: "Paramètres cabinet" },
    { key: "backups", label: "Sauvegardes" },
    { key: "users", label: "Utilisateurs" },
    { key: "network", label: "Réseau" },
  ];

  return (
    <div className="p-6">
      <h1 className="text-xl font-bold mb-5">Paramètres</h1>

      {/* Tab bar */}
      <div className="flex border-b border-border mb-6 gap-1">
        {tabs.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === key
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "cabinet" && <CabinetTab />}
      {tab === "backups" && <BackupsTab />}
      {tab === "users" && <UsersTab />}
      {tab === "network" && <NetworkTab />}
    </div>
  );
}
