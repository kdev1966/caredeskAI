import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { useNetwork } from "@/contexts/NetworkContext";
import { formatDate } from "@/lib/format";
import { IS_PRO } from "@/lib/edition";
import { CabinetTab } from "@/components/settings/CabinetTab";
import { BackupsTab } from "@/components/settings/BackupsTab";
import { ScheduleTab, ReasonsTab } from "@/components/settings/ScheduleTab";
import type { User, CreateUser, UpdateUser } from "@/types/user";
import type { NetworkConfig, ServerStatus } from "@/types/network";

// ─── Users tab ────────────────────────────────────────────────────────────────

const ROLE_LABELS: Record<string, string> = {
  admin: "Administrateur",
  secretary: "Secrétaire",
  doctor: "Médecin",
};

function UsersTab() {
  const { token } = useAuth();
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
        token, id: u.id,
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
  const { token } = useAuth();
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
      await invoke("create_user", { token, data: form });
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
  const { token } = useAuth();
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
      await invoke("update_user", { token, id: user.id, data: form });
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

// ─── Medications tab (Pro only) ───────────────────────────────────────────────

interface MedicationsInfo {
  count: number;
  imported_at: string | null;
  source: string | null;
}

interface ImportResult {
  count: number;
  imported_at: string;
}

function MedicationsTab() {
  const [info, setInfo] = useState<MedicationsInfo | null>(null);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const loadInfo = useCallback(async () => {
    try {
      const data = await invoke<MedicationsInfo>("get_medications_info");
      setInfo(data);
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => { loadInfo(); }, [loadInfo]);

  const handleImport = async () => {
    setResult(null);
    const selected = await openDialog({
      title: "Sélectionner le fichier liste_amm",
      filters: [{ name: "Classeur Excel", extensions: ["xls", "xlsx"] }],
      multiple: false,
      directory: false,
    });
    if (!selected) return;

    const filePath = selected as string;
    setImporting(true);
    try {
      const res = await invoke<ImportResult>("import_medications", { xlsPath: filePath });
      setResult({ ok: true, msg: `✓ ${res.count} médicaments importés (${res.imported_at})` });
      loadInfo();
    } catch (e) {
      setResult({ ok: false, msg: String(e) });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="max-w-xl space-y-5">
      {/* Current DB status */}
      <div className="bg-background border border-border rounded-lg p-5">
        <h3 className="font-semibold text-sm mb-4">Base de données médicaments (AMM Tunisie)</h3>
        {info ? (
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground mb-0.5">Médicaments</p>
              <p className="font-semibold text-lg">{info.count > 0 ? info.count.toLocaleString("fr-TN") : "—"}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-0.5">Dernière mise à jour</p>
              <p className="font-medium">{info.imported_at ? formatDate(info.imported_at) : "—"}</p>
            </div>
            {info.source && (
              <div className="col-span-2">
                <p className="text-xs text-muted-foreground mb-0.5">Source</p>
                <p className="text-xs font-mono text-muted-foreground">{info.source}</p>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Chargement...</p>
        )}
      </div>

      {/* Import section */}
      <div className="bg-background border border-border rounded-lg p-5 space-y-4">
        <div>
          <h3 className="font-semibold text-sm mb-1">Mettre à jour la base médicaments</h3>
          <p className="text-xs text-muted-foreground">
            Téléchargez la liste officielle sur{" "}
            <span className="font-mono">dpm.tn → Médicaments humains → Liste des médicaments</span>,
            puis sélectionnez le fichier XLS ici.
          </p>
        </div>

        <button
          onClick={handleImport}
          disabled={importing}
          className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm hover:opacity-90 disabled:opacity-50"
        >
          {importing ? "Import en cours..." : "Sélectionner un fichier XLS et importer"}
        </button>

        {result && (
          <div
            className={`px-3 py-2 rounded-md text-sm ${
              result.ok
                ? "bg-green-50 text-green-800 border border-green-200"
                : "bg-red-50 text-destructive border border-red-200"
            }`}
          >
            {result.msg}
          </div>
        )}

        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
          ⚠️ L'import remplace intégralement la base actuelle. Les médecins connectés bénéficient
          immédiatement de la nouvelle base sans redémarrage.
        </p>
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

type Tab = "cabinet" | "backups" | "users" | "schedule" | "reasons" | "network" | "medications";

export default function SettingsPage() {
  const [tab, setTab] = useState<Tab>("cabinet");

  const tabs: { key: Tab; label: string }[] = [
    { key: "cabinet", label: "Paramètres cabinet" },
    { key: "backups", label: "Sauvegardes" },
    { key: "users", label: "Utilisateurs" },
    { key: "schedule", label: "Plages horaires" },
    { key: "reasons", label: "Motifs RDV" },
    ...(IS_PRO ? [{ key: "network" as Tab, label: "Réseau" }] : []),
    ...(IS_PRO ? [{ key: "medications" as Tab, label: "Médicaments" }] : []),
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
      {tab === "schedule" && <ScheduleTab />}
      {tab === "reasons" && <ReasonsTab />}
      {tab === "network" && <NetworkTab />}
      {tab === "medications" && <MedicationsTab />}
    </div>
  );
}
