fn main() {
    // Enable FTS5 in bundled SQLite
    std::env::set_var("SQLITE_ENABLE_FTS5", "1");
    tauri_build::build()
}
