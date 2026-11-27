use std::sync::Mutex;
use tauri::{Emitter, Manager};
use tauri_plugin_shell::ShellExt;

mod license;
mod commands;
mod postgres;
mod receipt_share;

/// Holds the spawned API sidecar so we can kill it on exit.
pub(crate) struct ApiProcess(pub(crate) Mutex<Option<tauri_plugin_shell::process::CommandChild>>);

// ── Setup phases emitted to the React frontend ────────────────────────────
// The web app listens for "setup:progress" and "setup:done" / "setup:error".
#[derive(Clone, serde::Serialize)]
struct SetupProgress {
    phase:   &'static str,
    message: String,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .manage(ApiProcess(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            commands::verify_license_key,
            commands::save_license_key,
            commands::get_license_info,
            commands::get_app_data_dir,
            commands::open_external_url,
            receipt_share::share_receipt_image,
            commands::exit_app,
        ])
        .setup(|app| {
            // ── Open devtools in debug builds ──────────────────────────────
            #[cfg(debug_assertions)]
            {
                if let Some(w) = app.get_webview_window("main") {
                    w.open_devtools();
                }
            }

            let handle = app.handle().clone();

            // ── Acquire resource + app-data paths ─────────────────────────
            let raw_resource_dir = app.path().resource_dir()
                .unwrap_or_else(|_| std::env::current_exe()
                    .unwrap()
                    .parent()
                    .unwrap()
                    .to_path_buf());

            let raw_app_data_dir = app.path().app_data_dir()
                .unwrap_or_else(|_| {
                    let home = std::env::var("APPDATA")
                        .unwrap_or_else(|_| ".".to_string());
                    std::path::PathBuf::from(home).join("Restaurant POS")
                });

            let resource_dir = postgres::sanitize_path(raw_resource_dir);
            let app_data_dir = postgres::sanitize_path(raw_app_data_dir);

            eprintln!("[tauri] resource_dir : {}", resource_dir.display());
            eprintln!("[tauri] app_data_dir : {}", app_data_dir.display());

            // ── Background thread: start postgres then API ─────────────────
            std::thread::spawn(move || {
                // Give the webview a brief moment (1000ms) to mount and attach event listeners
                std::thread::sleep(std::time::Duration::from_millis(1000));

                let emit = |phase: &'static str, msg: &str| {
                    let _ = handle.emit("setup:progress", SetupProgress {
                        phase,
                        message: msg.to_string(),
                    });
                    eprintln!("[setup:{phase}] {msg}");
                };

                // ── 1. PostgreSQL ──────────────────────────────────────────
                let pg_bundle_dir = resource_dir.join("pg-bundle");

                if pg_bundle_dir.join("bin").join("postgres.exe").exists() {
                    // Bundled PostgreSQL is present — use it
                    let pg = postgres::PostgresManager::new(&resource_dir, &app_data_dir);

                    if !pg.is_initialized() {
                        emit("pg_init", "Initialising embedded database (first run)…");
                        if let Err(e) = pg.init_cluster() {
                            let _ = handle.emit("setup:error",
                                format!("Database init failed: {e}"));
                            return;
                        }
                    }

                    emit("pg_start", "Starting embedded database…");
                    if let Err(e) = pg.start() {
                        let _ = handle.emit("setup:error",
                            format!("Database start failed: {e}"));
                        return;
                    }

                    emit("pg_db", "Preparing restaurant database…");
                    if let Err(e) = pg.ensure_database() {
                        let _ = handle.emit("setup:error",
                            format!("Database creation failed: {e}"));
                        return;
                    }

                    // Store connection string so we can pass it to the sidecar
                    let db_url = pg.connection_string();

                    // ── 2. Run Prisma migrations ───────────────────────────
                    emit("migrate", "Applying database migrations…");
                    let api_bundle = resource_dir.join("api-bundle");
                    let node_exe   = api_bundle.join("node.exe");
                    let prisma_bin = {
                        let p1 = api_bundle.join("node_modules").join("prisma").join("build").join("index.js");
                        if p1.exists() {
                            p1
                        } else {
                            api_bundle.join("node_modules").join("prisma").join("bin.js")
                        }
                    };

                    if node_exe.exists() && prisma_bin.exists() {
                        let status = std::process::Command::new(&node_exe)
                            .arg(&prisma_bin)
                            .arg("migrate")
                            .arg("deploy")
                            .current_dir(&api_bundle)
                            .env("DATABASE_URL", &db_url)
                            .stdout(std::process::Stdio::null())
                            .stderr(std::process::Stdio::null())
                            .status();

                        match status {
                            Ok(s) if s.success() => {
                                eprintln!("[setup:migrate] Migrations applied OK");
                            }
                            Ok(s) => {
                                let _ = handle.emit("setup:error", format!("Database migration failed (exit {:?})", s.code()));
                                return;
                            }
                            Err(e) => {
                                let _ = handle.emit("setup:error", format!("Could not run database migrations: {e}"));
                                return;
                            }
                        }
                    }

                    // ── 3. Start API sidecar with injected DB config ───────
                    emit("api", "Starting API server…");
                    start_api_sidecar(&handle, Some(db_url));
                    eprintln!("[setup] Waiting for API server to report ready…");
                    if wait_for_api(4000, 25) {
                        eprintln!("[setup] API server is ready ✓");
                    } else {
                        eprintln!("[setup] WARNING: API health check timed out; proceeding anyway");
                    }

                } else {
                    // No bundled PostgreSQL — API connects to external PG via app-config.json
                    eprintln!("[setup] No pg-bundle found; using external database from app-config.json");
                    emit("api", "Starting API server…");
                    start_api_sidecar(&handle, None);
                    eprintln!("[setup] Waiting for API server to report ready…");
                    if wait_for_api(4000, 25) {
                        eprintln!("[setup] API server is ready ✓");
                    } else {
                        eprintln!("[setup] WARNING: API health check timed out; proceeding anyway");
                    }
                }

                // Signal React that setup is complete
                let _ = handle.emit("setup:done", ());
                eprintln!("[setup] Ready");
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            match event {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    // Intercept window close button (X) and Alt+F4 to confirm exit
                    api.prevent_close();
                    let _ = window.emit("request-app-exit", ());
                }
                tauri::WindowEvent::Destroyed => {
                    let app = window.app_handle();
                    if app.webview_windows().is_empty() {
                        // Kill API sidecar
                        let state = app.state::<ApiProcess>();
                        let child = state.0.lock().ok().and_then(|mut g| g.take());
                        if let Some(c) = child {
                            eprintln!("[tauri] Killing API sidecar");
                            let _ = c.kill();
                        }

                        // Stop embedded PostgreSQL if it was started
                        // We re-create the manager from known paths to call stop()
                        // (best-effort: if paths are unavailable, postgres auto-exits anyway)
                        if let (Ok(res), Ok(data)) = (
                            app.path().resource_dir(),
                            app.path().app_data_dir(),
                        ) {
                            let pg = postgres::PostgresManager::new(&res, &data);
                            if pg.is_running() {
                                pg.stop();
                            }
                        }
                    }
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running restaurant pos");
}

// ── Helpers ───────────────────────────────────────────────────────────────

fn start_api_sidecar(
    handle: &tauri::AppHandle,
    db_url: Option<String>,
) {
    match handle.shell().sidecar("api-server") {
        Ok(mut cmd) => {
            if let Ok(data_dir) = handle.path().app_data_dir() {
                cmd = cmd.env("UPLOADS_DIR", data_dir.join("uploads").to_string_lossy().to_string());
                cmd = cmd.env("LICENSE_FILE", data_dir.join("license.key").to_string_lossy().to_string());
                cmd = cmd.env("LICENSE_PUBLIC_KEY", env!("LICENSE_PUBLIC_KEY"));
            }
            if let Some(url) = db_url {
                cmd = cmd.env("DATABASE_URL", url);
            }
            match cmd.spawn() {
                Ok((_rx, child)) => {
                    eprintln!("[tauri] API sidecar started");
                    let state = handle.state::<ApiProcess>();
                    *state.0.lock().unwrap() = Some(child);
                }
                Err(e) => {
                    eprintln!("[tauri] WARNING: failed to spawn API sidecar: {e}");
                }
            }
        }
        Err(e) => {
            eprintln!("[tauri] WARNING: api-server sidecar not found: {e}");
        }
    }
}

fn wait_for_api(port: u16, max_seconds: u64) -> bool {
    let addr_str = format!("127.0.0.1:{}", port);
    let Ok(addr) = addr_str.parse::<std::net::SocketAddr>() else {
        return false;
    };
    let start = std::time::Instant::now();
    let timeout = std::time::Duration::from_millis(500);

    while start.elapsed().as_secs() < max_seconds {
        if let Ok(mut stream) = std::net::TcpStream::connect_timeout(&addr, timeout) {
            use std::io::{Read, Write};
            let _ = stream.set_read_timeout(Some(timeout));
            let req = format!("GET /health HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n", port);
            if stream.write_all(req.as_bytes()).is_ok() {
                let mut buf = [0u8; 256];
                if let Ok(n) = stream.read(&mut buf) {
                    if n > 0 && String::from_utf8_lossy(&buf[..n]).contains("200 OK") {
                        return true;
                    }
                }
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(300));
    }
    false
}
