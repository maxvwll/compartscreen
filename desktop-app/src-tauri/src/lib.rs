mod audio;
mod desktop;
mod native;
mod network;
use std::sync::atomic::Ordering;
use tauri::Manager;

use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};

#[cfg(not(target_os = "linux"))]
use tauri::webview::{PermissionKind, PermissionResponse};

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            desktop::focus(app)
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .max_file_size(1000000)
                .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepSome(3))
                .build(),
        )
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .on_window_event(|w, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if w.try_state::<desktop::Local>()
                    .is_some_and(|s| s.active.load(Ordering::SeqCst))
                {
                    api.prevent_close();
                    let _ = w.hide();
                }
            }
        })
        .setup(|app| {
            desktop::setup(app)?;
            app.manage(audio::Audio::default());
            let cfg = &app.config().app.windows[0];
            let builder = WebviewWindowBuilder::from_config(app, cfg)?
                .on_navigation(|url| {
                    matches!(
                        (url.scheme(), url.host_str()),
                        ("tauri", Some("localhost"))
                            | ("http", Some("tauri.localhost"))
                            | ("https", Some("tauri.localhost"))
                    ) || (cfg!(debug_assertions)
                        && url.origin().ascii_serialization() == "http://127.0.0.1:1420")
                })
                .on_new_window(|_, _| NewWindowResponse::Deny);
            #[cfg(not(target_os = "linux"))]
            let builder = builder.on_permission_request(|_, kind| match kind {
                PermissionKind::DisplayCapture | PermissionKind::Autoplay => {
                    PermissionResponse::Allow
                }
                PermissionKind::Camera => PermissionResponse::Deny,
                _ => PermissionResponse::Default,
            });
            let window = builder.build()?;
            native::configure(&window)?;
            #[cfg(all(windows, not(debug_assertions)))]
            window.with_webview(|view| {
                use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
                use windows_core::Interface;
                let harden = || unsafe {
                    let s = view.controller().CoreWebView2()?.Settings()?;
                    s.SetAreDevToolsEnabled(false)?;
                    s.SetAreDefaultContextMenusEnabled(false)?;
                    s.cast::<ICoreWebView2Settings3>()?
                        .SetAreBrowserAcceleratorKeysEnabled(false)
                };
                if let Err(e) = harden() {
                    log::warn!("WebView2 settings: {e}");
                }
            })?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            audio::audio_sources,
            audio::open_audio,
            audio::read_audio,
            audio::close_audio,
            network::open_session,
            network::close_session,
            network::send_event,
            desktop::settings,
            desktop::set_hotkey,
            desktop::call_state,
            native::save_attachment,
            native::open_link
        ])
        .run(tauri::generate_context!())
        .expect("Falha ao iniciar o CompartScreen");
}


#[cfg(windows)]
pub fn audio_worker() -> Option<i32> {
    audio::worker::entry()
}
