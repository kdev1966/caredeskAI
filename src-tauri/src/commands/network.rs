use crate::models::auth::{SessionStore, SESSION_TIMEOUT_SECS};
use crate::server::{LanAppData, LanServerState};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};

// ─── Types ────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkConfig {
    /// "standalone" | "server" | "client"
    pub mode: String,
    /// IP of the server (used in client mode)
    pub server_ip: String,
    pub server_port: u16,
}

impl Default for NetworkConfig {
    fn default() -> Self {
        NetworkConfig {
            mode: "standalone".to_string(),
            server_ip: String::new(),
            server_port: 9876,
        }
    }
}

#[derive(Debug, Serialize)]
pub struct ServerStatus {
    pub running: bool,
    pub address: Option<String>,
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

fn config_path(app_handle: &AppHandle) -> PathBuf {
    app_handle
        .path()
        .app_data_dir()
        .unwrap_or_default()
        .join("network_config.json")
}

fn db_path(app_handle: &AppHandle) -> PathBuf {
    app_handle
        .path()
        .app_data_dir()
        .unwrap_or_default()
        .join("caredesk.db")
}

// ─── Tauri commands ───────────────────────────────────────────────────────────

/// Returns the local LAN IP address of this machine.
#[tauri::command]
pub fn get_local_ip() -> String {
    match local_ip_address::local_ip() {
        Ok(ip) => ip.to_string(),
        Err(_) => "127.0.0.1".to_string(),
    }
}

/// Reads the network config from disk (or returns defaults).
#[tauri::command]
pub fn get_network_config(app_handle: AppHandle) -> NetworkConfig {
    let path = config_path(&app_handle);
    if path.exists() {
        if let Ok(data) = std::fs::read_to_string(&path) {
            if let Ok(cfg) = serde_json::from_str::<NetworkConfig>(&data) {
                return cfg;
            }
        }
    }
    NetworkConfig::default()
}

/// Persists the network config to disk.
#[tauri::command]
pub fn save_network_config(app_handle: AppHandle, config: NetworkConfig) -> Result<(), String> {
    let path = config_path(&app_handle);
    let json = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| e.to_string())?;
    Ok(())
}

/// Returns whether the LAN server is running and on which address.
#[tauri::command]
pub fn get_lan_server_status(lan_state: State<LanServerState>) -> ServerStatus {
    let running = lan_state.handle.lock().map(|h| h.is_some()).unwrap_or(false);
    let address = lan_state.address.lock().ok().and_then(|a| a.clone());
    ServerStatus { running, address }
}

/// Starts the Actix-web LAN server on port `port`.
/// Returns the address (e.g. "192.168.1.10:9876") on success.
#[tauri::command]
pub async fn start_lan_server(
    lan_state: State<'_, LanServerState>,
    session_store: State<'_, SessionStore>,
    app_handle: AppHandle,
    port: u16,
) -> Result<String, String> {
    // Check if already running (release lock before await)
    {
        let guard = lan_state.handle.lock().map_err(|e| e.to_string())?;
        if guard.is_some() {
            return Err("Le serveur est déjà en cours d'exécution.".into());
        }
    }

    let db = db_path(&app_handle);
    let sessions = session_store.sessions.clone();
    let app_data = LanAppData {
        db_path: db,
        sessions,
    };

    let addr = format!("0.0.0.0:{}", port);
    let server_handle = crate::server::start_server(&addr, app_data)
        .await
        .map_err(|e| e.to_string())?;

    let local_ip = get_local_ip();
    let address = format!("{}:{}", local_ip, port);

    {
        let mut guard = lan_state.handle.lock().map_err(|e| e.to_string())?;
        *guard = Some(server_handle);
    }
    {
        let mut guard = lan_state.address.lock().map_err(|e| e.to_string())?;
        *guard = Some(address.clone());
    }

    Ok(address)
}

/// Gracefully stops the LAN server.
#[tauri::command]
pub async fn stop_lan_server(lan_state: State<'_, LanServerState>) -> Result<(), String> {
    // Take handle out of the mutex (drop lock before await)
    let maybe_handle = {
        let mut guard = lan_state.handle.lock().map_err(|e| e.to_string())?;
        guard.take()
    };

    if let Some(handle) = maybe_handle {
        handle.stop(true).await;
    }

    let mut guard = lan_state.address.lock().map_err(|e| e.to_string())?;
    *guard = None;

    Ok(())
}

/// Returns the count of active (non-expired) sessions on this machine.
/// Useful for the secretary dashboard to know how many client PCs are connected.
#[tauri::command]
pub fn get_active_sessions_count(session_store: State<SessionStore>) -> usize {
    let now = Utc::now().timestamp();
    session_store
        .sessions
        .lock()
        .map(|s| {
            s.values()
                .filter(|sess| now - sess.last_activity < SESSION_TIMEOUT_SECS)
                .count()
        })
        .unwrap_or(0)
}

/// Proxies an HTTP request to the LAN server via Rust reqwest.
/// Bypasses WebView2 mixed-content and CSP restrictions in production builds.
#[tauri::command]
pub async fn proxy_request(
    app_handle: AppHandle,
    method: String,
    url: String,
    body: Option<String>,
    token: Option<String>,
) -> Result<String, String> {
    // Validate URL against configured server to prevent SSRF
    let cfg = get_network_config(app_handle);
    if cfg.mode == "client" {
        let allowed = format!("http://{}:{}", cfg.server_ip, cfg.server_port);
        if !url.starts_with(&allowed) {
            return Err(format!("URL non autorisée: {}", url));
        }
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;

    let mut builder = match method.to_uppercase().as_str() {
        "GET"    => client.get(&url),
        "POST"   => client.post(&url),
        "PATCH"  => client.patch(&url),
        "PUT"    => client.put(&url),
        "DELETE" => client.delete(&url),
        m        => return Err(format!("Méthode non supportée: {}", m)),
    };

    if let Some(t) = token {
        if !t.is_empty() {
            builder = builder.header("Authorization", format!("Bearer {}", t));
        }
    }
    if let Some(b) = body {
        builder = builder
            .header("Content-Type", "application/json")
            .body(b);
    }

    match builder.send().await {
        Ok(resp) => {
            let status = resp.status();
            let text = resp.text().await.map_err(|e| e.to_string())?;
            if status.is_success() {
                Ok(text)
            } else {
                Err(text)
            }
        }
        Err(e) => Err(e.to_string()),
    }
}

/// Tests connectivity to a CareDesk server at `base_url` (e.g. "http://192.168.1.10:9876").
/// Returns true if the server health check passes.
#[tauri::command]
pub async fn test_server_connection(base_url: String) -> Result<bool, String> {
    let url = format!("{}/api/health", base_url.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .build()
        .map_err(|e| e.to_string())?;

    match client.get(&url).send().await {
        Ok(resp) => Ok(resp.status().is_success()),
        Err(_) => Ok(false),
    }
}
