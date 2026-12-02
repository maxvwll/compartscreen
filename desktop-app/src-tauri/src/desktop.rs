use rusqlite::Connection;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
pub struct Local {
    db: Mutex<Connection>,
    pub active: AtomicBool,
}
pub fn focus(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
pub fn setup(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&dir)?;
    let db = Connection::open(dir.join("desktop.sqlite3"))?;
    db.execute_batch("PRAGMA journal_mode=WAL;CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY,ptt INTEGER NOT NULL DEFAULT 0,invite TEXT); INSERT OR IGNORE INTO settings(id) VALUES(1);CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,at TEXT DEFAULT CURRENT_TIMESTAMP,event TEXT NOT NULL);")?;
    app.manage(Local {
        db: Mutex::new(db),
        active: AtomicBool::new(false),
    });
    app.manage(crate::network::Network::default());
    let open = MenuItem::with_id(app, "open", "Abrir", true, None::<&str>)?;
    let mute = MenuItem::with_id(app, "mute", "Alternar mute", true, None::<&str>)?;
    let exit = MenuItem::with_id(app, "quit", "Encerrar", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &mute, &exit])?;
    TrayIconBuilder::new()
        .icon(app.default_window_icon().ok_or("Ícone ausente")?.clone())
        .menu(&menu)
        .tooltip("CompartScreen")
        .on_menu_event(|app, e| match e.id.as_ref() {
            "open" => focus(app),
            "mute" => {
                let _ = app.emit("mic-toggle", ());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    if let Err(e) = app
        .global_shortcut()
        .on_shortcut("Ctrl+Shift+M", |a, _, e| {
            if e.state() == ShortcutState::Pressed {
                let _ = a.emit("mic-toggle", ());
            }
        })
    {
        log::warn!("Mute indisponível: {e}");
    }
    if let Err(e) = app
        .global_shortcut()
        .on_shortcut("Ctrl+Shift+Space", |a, _, e| {
            let _ = a.emit("mic-ptt", e.state() == ShortcutState::Pressed);
        })
    {
        log::warn!("PTT indisponível: {e}");
    }
    Ok(())
}
#[tauri::command]
pub fn settings(
    local: tauri::State<'_, Local>,

    ptt: Option<bool>,
) -> Result<serde_json::Value, String> {
    let db = local.db.lock().unwrap();
    if let Some(p) = ptt {
        db.execute("UPDATE settings SET ptt=? WHERE id=1", [p])
            .map_err(|e| e.to_string())?;
    }
    let p: bool = db
        .query_row("SELECT ptt FROM settings WHERE id=1", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    Ok(serde_json::json!({"ptt":p}))
}
#[tauri::command]
pub fn call_state(local: tauri::State<'_, Local>, active: bool) -> Result<(), String> {
    if local.active.swap(active, Ordering::SeqCst) != active {
        let db = local.db.lock().unwrap();
        let ev = if active { "room_joined" } else { "room_left" };
        db.execute("INSERT INTO events(event) VALUES(?)", [ev])
            .map_err(|e| e.to_string())?;
        db.execute(
            "DELETE FROM events WHERE id <= (SELECT MAX(id)-250 FROM events)",
            [],
        )
        .map_err(|e| e.to_string())?;
        log::info!("{ev}");
    }
    Ok(())
}
