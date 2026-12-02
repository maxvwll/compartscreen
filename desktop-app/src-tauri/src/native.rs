use std::io::Write;
use tauri::ipc::{InvokeBody, Request};

pub fn configure(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    #[cfg(windows)]
    window.with_webview(|view| {
        use webview2_com::{
            Microsoft::Web::WebView2::Win32::ICoreWebView2_27, ScreenCaptureStartingEventHandler,
        };
        use windows_core::Interface;
        // The engine owns the registered callback until its controller is destroyed.
        let install = || unsafe {
            let core: ICoreWebView2_27 = view.controller().CoreWebView2()?.cast()?;
            let mut token = 0;
            core.add_ScreenCaptureStarting(
                &ScreenCaptureStartingEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        args.SetCancel(false)?;
                    }
                    Ok(())
                })),
                &mut token,
            )
        };
        if let Err(error) = install() {
            eprintln!("Seletor padrão do WebView2: {error}");
        }
    })?;
    #[cfg(target_os = "linux")]
    window.with_webview(|view| {
        use webkit2gtk::{
            glib::{object::ObjectType, prelude::Cast},
            PermissionRequestExt, SettingsExt, UserMediaPermissionRequest, WebViewExt,
        };
        view.inner().connect_permission_request(|_, request| {
            let Some(media) = request.downcast_ref::<UserMediaPermissionRequest>() else {
                return false;
            };
            // WebKitGTK exposes the display predicate as a C function. Ordinary
            // camera and microphone requests never qualify for this branch.
            let display = unsafe {
                webkit2gtk::ffi::webkit_user_media_permission_is_for_display_device(media.as_ptr())
                    != 0
            };
            if display {
                request.allow();
            } else {
                request.deny();
            }
            true
        });
        if let Some(settings) = WebViewExt::settings(&view.inner()) {
            settings.set_enable_media_stream(true);
            settings.set_enable_webrtc(true);
        }
    })?;
    #[cfg(target_os = "macos")]
    let _ = window;
    Ok(())
}

#[tauri::command]
pub fn open_link(link: String) -> Result<(), String> {
    let url = tauri::Url::parse(&link).map_err(|e| e.to_string())?;
    if !matches!(url.scheme(), "http" | "https") || !url.has_host() {
        return Err("Link inválido".into());
    }
    open::that_detached(url.as_str()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_attachment(request: Request<'_>) -> Result<bool, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Conteúdo inválido".into());
    };
    if bytes.len() > 25 * 1024 * 1024 {
        return Err("Limite de 25 MiB".into());
    }
    // The suggested basename comes from a peer. The local user chooses the destination.
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("anexo");
    let safe: String = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || " ._-".contains(*c))
        .take(120)
        .collect();
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_file_name(safe.trim_matches('.'))
        .save_file()
        .await
    else {
        return Ok(false);
    };
    let path = file.path().to_owned();
    let data = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || -> std::io::Result<()> {
        let dir = path.parent().ok_or(std::io::ErrorKind::InvalidInput)?;
        let mut temp = tempfile::NamedTempFile::new_in(dir)?;
        temp.write_all(&data)?;
        temp.persist(path)?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    Ok(true)
}
