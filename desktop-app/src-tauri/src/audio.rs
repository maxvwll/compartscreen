// Process loopback stays in the desktop process. Only the selected trees
// reach the WebView. No loopback data is written to disk.
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::ipc::Response;
use tokio::sync::{mpsc, oneshot};

type Receiver = Arc<tokio::sync::Mutex<mpsc::Receiver<Vec<u8>>>>;
#[derive(Default)]
pub struct Audio(Mutex<HashMap<String, Receiver>>);
impl Audio {
    pub fn reset(&self) {
        self.0.lock().unwrap().clear();
    }
}

#[derive(serde::Serialize)]
pub struct Source {
    pid: u32,
    title: String,
}

#[tauri::command]
pub fn audio_sources() -> Vec<Source> {
    #[cfg(windows)]
    {
        capture::sources()
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

#[tauri::command]
pub async fn open_audio(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, Audio>,
    key: String,
    pid: Option<u32>,
) -> Result<(), String> {
    if key.len() != 36 || !key.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-') {
        return Err("Identificador de captura inválido.".into());
    }
    if let Some(p) = pid {
        if !audio_sources().iter().any(|s| s.pid == p) {
            return Err("A janela escolhida foi fechada. Selecione o aplicativo novamente.".into());
        }
    }
    #[cfg(windows)]
    let root = if let Some(target) = pid {
        target
    } else {
        // Voice playback is rendered by the WebView2 audio service. Its
        // browser PID remains the correct exclusion root even if broker-launched.
        let (send, result) = oneshot::channel();
        window
            .with_webview(move |view| {
                let mut browser = 0;
                let ok = unsafe {
                    view.controller()
                        .CoreWebView2()
                        .and_then(|v| v.BrowserProcessId(&mut browser))
                }
                .is_ok();
                let _ = send.send(if ok { browser } else { 0 });
            })
            .map_err(|e| e.to_string())?;
        let browser = result.await.map_err(|_| "Janela encerrada.")?;
        if browser == 0 {
            return Err("Não foi possível isolar a chamada.".into());
        }
        browser
    };
    #[cfg(not(windows))]
    let _ = window;
    let (tx, rx) = mpsc::channel(6);
    let (ready, started) = oneshot::channel();
    {
        let mut slots = state.0.lock().unwrap();
        if slots.contains_key(&key) || slots.len() >= 3 {
            return Err("Selecione até três aplicativos.".into());
        }
        slots.insert(key.clone(), Arc::new(tokio::sync::Mutex::new(rx)));
    }
    std::thread::spawn(move || {
        #[cfg(windows)]
        capture::run(root, pid.is_some(), tx, ready);
        #[cfg(not(windows))]
        {
            drop(tx);
            let _ = ready.send(Err("A captura por aplicativo exige Windows.".to_string()));
        }
    });
    match tokio::time::timeout(Duration::from_secs(8), started).await {
        Ok(Ok(Ok(()))) => Ok(()),
        result => {
            state.0.lock().unwrap().remove(&key);
            Err(match result {
                Ok(Ok(Err(e))) => e,
                _ => "O Windows não iniciou o áudio a tempo.".into(),
            })
        }
    }
}
#[tauri::command]
pub async fn read_audio(state: tauri::State<'_, Audio>, key: String) -> Result<Response, String> {
    let rx = state
        .0
        .lock()
        .unwrap()
        .get(&key)
        .cloned()
        .ok_or("Captura encerrada.")?;
    let mut rx = rx.lock().await;
    match tokio::time::timeout(Duration::from_millis(300), rx.recv()).await {
        Ok(Some(data)) => Ok(Response::new(data)),
        Ok(None) => Err("O Windows encerrou a captura de áudio.".into()),
        Err(_) => Ok(Response::new(Vec::new())),
    }
}
#[tauri::command]
pub fn close_audio(state: tauri::State<'_, Audio>, key: String) {
    state.0.lock().unwrap().remove(&key);
}

#[cfg(windows)]
mod capture {
    use super::*;
    use std::{
        collections::BTreeMap,
        mem::{size_of, ManuallyDrop},
    };
    use windows::{
        core::{implement, Interface, Result as WinResult, HRESULT},
        Win32::{
            Foundation::{HWND, LPARAM, WAIT_OBJECT_0, WAIT_TIMEOUT},
            Media::Audio::*,
            System::{
                Com::{
                    CoInitializeEx, CoUninitialize, StructuredStorage::*, BLOB,
                    COINIT_MULTITHREADED,
                },
                Threading::{CreateEventW, WaitForSingleObject},
                Variant::VT_BLOB,
            },
            UI::WindowsAndMessaging::*,
        },
    };

    pub fn sources() -> Vec<Source> {
        unsafe extern "system" fn visit(hwnd: HWND, data: LPARAM) -> windows_core::BOOL {
            unsafe {
                let mut pid = 0;
                GetWindowThreadProcessId(hwnd, Some(&mut pid));
                if pid != 0
                    && pid != std::process::id()
                    && IsWindowVisible(hwnd).as_bool()
                    && GetWindow(hwnd, GW_OWNER).is_err()
                {
                    let mut title = [0u16; 256];
                    let len = GetWindowTextW(hwnd, &mut title);
                    if len > 0 {
                        let list = &mut *(data.0 as *mut BTreeMap<u32, String>);
                        list.entry(pid)
                            .or_insert_with(|| String::from_utf16_lossy(&title[..len as usize]));
                    }
                }
                true.into()
            }
        }
        let mut list = BTreeMap::<u32, String>::new();
        unsafe {
            let _ = EnumWindows(Some(visit), LPARAM(&mut list as *mut _ as isize));
        }
        let mut out: Vec<_> = list
            .into_iter()
            .map(|(pid, title)| Source { pid, title })
            .collect();
        out.sort_by(|a, b| a.title.cmp(&b.title));
        out
    }

    #[implement(IActivateAudioInterfaceCompletionHandler)]
    struct Completion(std::sync::mpsc::SyncSender<()>);
    impl IActivateAudioInterfaceCompletionHandler_Impl for Completion_Impl {
        fn ActivateCompleted(
            &self,
            _: windows_core::Ref<IActivateAudioInterfaceAsyncOperation>,
        ) -> WinResult<()> {
            let _ = self.0.try_send(());
            Ok(())
        }
    }
    unsafe fn activate(root: u32, include: bool) -> WinResult<IAudioClient> {
        let mut params = AUDIOCLIENT_ACTIVATION_PARAMS {
            ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
            Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
                ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
                    TargetProcessId: root,
                    ProcessLoopbackMode: if include {
                        PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE
                    } else {
                        PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE
                    },
                },
            },
        };
        let variant = PROPVARIANT {
            Anonymous: PROPVARIANT_0 {
                Anonymous: ManuallyDrop::new(PROPVARIANT_0_0 {
                    vt: VT_BLOB,
                    Anonymous: PROPVARIANT_0_0_0 {
                        blob: BLOB {
                            cbSize: size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>() as u32,
                            pBlobData: (&mut params as *mut AUDIOCLIENT_ACTIVATION_PARAMS).cast(),
                        },
                    },
                    ..Default::default()
                }),
            },
        };
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        let done: IActivateAudioInterfaceCompletionHandler = Completion(tx).into();
        let op = ActivateAudioInterfaceAsync(
            VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
            &IAudioClient::IID,
            Some(&variant),
            &done,
        )?;
        rx.recv_timeout(Duration::from_secs(6))
            .map_err(|_| windows_core::Error::from_hresult(HRESULT(0x800705B4u32 as i32)))?;
        let mut status = HRESULT(0);
        let mut object = None;
        op.GetActivateResult(&mut status, &mut object)?;
        status.ok()?;
        object.ok_or_else(windows_core::Error::empty)?.cast()
    }
    unsafe fn stream(
        root: u32,
        include: bool,
        tx: mpsc::Sender<Vec<u8>>,
        ready: &mut Option<oneshot::Sender<Result<(), String>>>,
    ) -> WinResult<()> {
        let event = windows_core::Owned::new(CreateEventW(None, false, false, None)?);
        let client = activate(root, include)?;
        let format = WAVEFORMATEX {
            wFormatTag: 1,
            nChannels: 2,
            nSamplesPerSec: 48000,
            nAvgBytesPerSec: 192000,
            nBlockAlign: 4,
            wBitsPerSample: 16,
            cbSize: 0,
        };
        client.Initialize(
            AUDCLNT_SHAREMODE_SHARED,
            AUDCLNT_STREAMFLAGS_LOOPBACK
                | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
                | AUDCLNT_STREAMFLAGS_EVENTCALLBACK,
            0,
            0,
            &format,
            None,
        )?;
        let reader: IAudioCaptureClient = client.GetService()?;
        client.SetEventHandle(*event)?;
        client.Start()?;
        if ready.take().unwrap().send(Ok(())).is_err() {
            return Ok(());
        }
        while !tx.is_closed() {
            match WaitForSingleObject(*event, 150) {
                WAIT_OBJECT_0 => {}
                WAIT_TIMEOUT => continue,
                _ => return Err(windows_core::Error::from_thread()),
            }
            let mut block = Vec::new();
            while block.len() < 32768 && reader.GetNextPacketSize()? > 0 {
                let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
                reader.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                let bytes = frames as usize * 4;
                if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null() {
                    block.resize(block.len() + bytes, 0);
                } else {
                    block.extend_from_slice(std::slice::from_raw_parts(data, bytes));
                }
                reader.ReleaseBuffer(frames)?;
            }
            if !block.is_empty() {
                let _ = tx.try_send(block);
            }
        }
        client.Stop()
    }
    pub fn run(
        root: u32,
        include: bool,
        tx: mpsc::Sender<Vec<u8>>,
        ready: oneshot::Sender<Result<(), String>>,
    ) {
        let mut ready = Some(ready);
        let result = unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED)
                .ok()
                .and_then(|_| {
                    let result = stream(root, include, tx, &mut ready);
                    CoUninitialize();
                    result
                })
        };
        if let (Err(error), Some(reply)) = (result, ready) {
            let _ = reply.send(Err(format!(
                "Captura isolada indisponível ({:08X}). Requer Windows build 20348 ou superior.",
                error.code().0
            )));
        }
    }
}
