// Process loopback runs in an isolated local worker. Only the selected trees
// reach the WebView. No loopback data is written to disk.
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::ipc::Response;
use tokio::sync::{mpsc, oneshot};

type CaptureFrame = Result<Vec<u8>, String>;
type Receiver = Arc<tokio::sync::Mutex<mpsc::Receiver<CaptureFrame>>>;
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
    let receiver = Arc::new(tokio::sync::Mutex::new(rx));
    {
        let mut slots = state.0.lock().unwrap();
        if slots.contains_key(&key) || slots.len() >= 3 {
            return Err("Selecione até três aplicativos.".into());
        }
        slots.insert(key.clone(), receiver.clone());
    }
    #[cfg(windows)]
    tauri::async_runtime::spawn(worker::receive(root, pid.is_some(), tx, ready));
    #[cfg(not(windows))]
    {
        drop(tx);
        let _ = ready.send(Err("A captura por aplicativo exige Windows.".to_string()));
    }
    let started = tokio::time::timeout(Duration::from_secs(8), started).await;
    match started {
        Ok(Ok(Ok(())))
            if state
                .0
                .lock()
                .unwrap()
                .get(&key)
                .is_some_and(|slot| Arc::ptr_eq(slot, &receiver)) =>
        {
            Ok(())
        }
        Ok(Ok(Ok(()))) => Err("Captura encerrada.".into()),
        result => {
            remove_slot(&state, &key, &receiver);
            Err(match result {
                Ok(Ok(Err(e))) => e,
                _ => "O Windows não iniciou o áudio a tempo.".into(),
            })
        }
    }
}
fn remove_slot(state: &Audio, key: &str, receiver: &Receiver) {
    let mut slots = state.0.lock().unwrap();
    if slots
        .get(key)
        .is_some_and(|slot| Arc::ptr_eq(slot, receiver))
    {
        slots.remove(key);
    }
}

#[cfg(windows)]
pub(crate) mod worker;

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
        Ok(Some(frame)) => frame.map(Response::new),
        Ok(None) => Err("O Windows encerrou a captura de áudio.".into()),
        Err(_) => Ok(Response::new(Vec::new())),
    }
}
#[tauri::command]
pub fn close_audio(state: tauri::State<'_, Audio>, key: String) {
    state.0.lock().unwrap().remove(&key);
}

#[cfg(windows)]
pub(crate) mod capture {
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
                    CoInitializeEx, CoUninitialize, CoTaskMemAlloc, StructuredStorage::*, BLOB,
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
        let params = AUDIOCLIENT_ACTIVATION_PARAMS {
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
        // PROPVARIANT::drop calls PropVariantClear, which owns and frees VT_BLOB
        // with the COM allocator. Never put a borrowed stack address in it.
        let size = size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>();
        let payload = CoTaskMemAlloc(size).cast::<AUDIOCLIENT_ACTIVATION_PARAMS>();
        if payload.is_null() {
            return Err(windows_core::Error::from_hresult(HRESULT(0x8007000Eu32 as i32)));
        }
        payload.write(params);
        let variant = PROPVARIANT {
            Anonymous: PROPVARIANT_0 {
                Anonymous: ManuallyDrop::new(PROPVARIANT_0_0 {
                    vt: VT_BLOB,
                    Anonymous: PROPVARIANT_0_0_0 {
                        blob: BLOB {
                            cbSize: size as u32,
                            pBlobData: payload.cast(),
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
    const MAX_BLOCK: usize = 1024 * 1024;

    unsafe fn stream(
        root: u32,
        include: bool,
        started: impl FnOnce() -> bool,
        mut packet: impl FnMut(Vec<u8>) -> bool,
        stopped: impl Fn() -> bool,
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
        if !started() {
            return client.Stop();
        }
        while !stopped() {
            match WaitForSingleObject(*event, 150) {
                WAIT_OBJECT_0 => {}
                WAIT_TIMEOUT => {
                    if !packet(Vec::new()) {
                        break;
                    }
                    continue;
                }
                _ => return Err(windows_core::Error::from_thread()),
            }
            let mut block = Vec::new();
            while let next @ 1.. = reader.GetNextPacketSize()? {
                if next as usize > (MAX_BLOCK - block.len()) / 4 {
                    if block.is_empty() {
                        return Err(windows_core::Error::from_hresult(HRESULT(
                            0x8007000Du32 as i32,
                        )));
                    }
                    break;
                }
                let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
                reader.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                if frames != next {
                    reader.ReleaseBuffer(frames)?;
                    return Err(windows_core::Error::from_hresult(HRESULT(
                        0x8007000Du32 as i32,
                    )));
                }
                let bytes = frames as usize * 4;
                if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null() {
                    block.resize(block.len() + bytes, 0);
                } else {
                    block.extend_from_slice(std::slice::from_raw_parts(data, bytes));
                }
                reader.ReleaseBuffer(frames)?;
            }
            if !packet(block) {
                break;
            }
        }
        client.Stop()
    }
    pub const PACKET_LIMIT: usize = MAX_BLOCK;

    pub fn run(
        root: u32,
        include: bool,
        started: impl FnOnce() -> bool,
        packet: impl FnMut(Vec<u8>) -> bool,
        stopped: impl Fn() -> bool,
    ) -> WinResult<()> {
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
            let result = stream(root, include, started, packet, stopped);
            CoUninitialize();
            result
        }
    }

    pub fn error_message(code: i32) -> String {
        format!(
            "Captura isolada indisponível ({code:08X}). Requer Windows build 20348 ou superior."
        )
    }
}
