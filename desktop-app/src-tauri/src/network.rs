use compartscreen_direct::{addresses, dial, read_event, write_event, Host, Profile, PORT};
use serde_json::{json, Value};
use std::{sync::Mutex, time::Duration};
use tauri::{ipc::Channel, Manager};
use tokio::{
    io::split,
    sync::{mpsc, watch},
    time::timeout,
};

#[derive(Default)]
pub struct Network(Mutex<Session>);
#[derive(Default)]
struct Session {
    generation: u64,
    stop: Option<watch::Sender<bool>>,
    tx: Option<mpsc::Sender<Value>>,
}
impl Network {
    fn reset(&self) -> u64 {
        let mut s = self.0.lock().unwrap();
        s.generation += 1;
        s.stop.take();
        s.tx.take();
        s.generation
    }
}
#[tauri::command]
pub fn close_session(net: tauri::State<'_, Network>, audio: tauri::State<'_, crate::audio::Audio>) {
    net.reset();
    audio.reset();
}
#[tauri::command]
pub fn send_event(net: tauri::State<'_, Network>, data: Value) -> Result<(), String> {
    net.0
        .lock()
        .unwrap()
        .tx
        .as_ref()
        .ok_or("Conversa encerrada")?
        .try_send(data)
        .map_err(|_| "Fila cheia. Aguarde um instante.".into())
}
#[tauri::command]
pub async fn open_session(
    app: tauri::AppHandle,
    invite: Option<String>,
    port:Option<u16>, open:Option<bool>,
    profile: Profile,
    events: Channel<Value>,
) -> Result<(), String> {
    profile.validate().map_err(|e| e.to_string())?;
    let net = app.state::<Network>();
    let gen = net.reset();
    app.state::<crate::audio::Audio>().reset();
    let host = if invite.is_none() {
        let port=port.unwrap_or(PORT);if port==0{return Err("Porta inválida".into())} Some(Host::with_access(port,open.unwrap_or(false)).await.map_err(|e| format!("{e:#}"))?)
    } else {
        None
    };
    let target = match &host {
        Some(h) => format!("127.0.0.1:{}#{}", h.port, h.key),
        None => invite.unwrap(),
    };
    let (link, mut ready, addr) = dial(&target, profile).await.map_err(|e| format!("{e:#}"))?;
    let ips = addresses();
    let targets = host
        .as_ref()
        .map(|h| {
            ips.iter()
                .map(|ip| if open==Some(true){format!("{ip}:{}",h.port)}else{format!("{ip}:{}#{}", h.port, h.key)})
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    if host.is_some() && targets.is_empty() {
        return Err("Nenhuma interface IPv4 ativa. Conecte ao Wi-Fi, cabo ou VPN.".into());
    }
    let stun = if host.is_some() {
        ips.iter()
            .map(|ip| format!("stun:{ip}:{}", addr.port()))
            .collect::<Vec<_>>()
    } else {
        vec![format!("stun:{addr}")]
    };
    ready["servers"] = json!([{"urls":stun}]);
    ready["networks"]=json!(compartscreen_direct::network_labels());
    ready["invites"] = json!(targets);
    let (tx, mut rx) = mpsc::channel::<Value>(128);
    let (stop, mut end) = watch::channel(false);
    {
        let mut s = net.0.lock().unwrap();
        if s.generation != gen {
            return Err("Conexão cancelada".into());
        }
        s.tx = Some(tx.clone());
        s.stop = Some(stop);
    }
    if let Err(e) = events.send(ready) {
        let mut state = net.0.lock().unwrap();
        if state.generation == gen {
            state.stop.take();
            state.tx.take();
        }
        return Err(e.to_string());
    }
    tauri::async_runtime::spawn(async move {
        let _host = host;
        let (mut rd, mut wr) = split(link);
        let reader = async {
            loop {
                let v = timeout(Duration::from_secs(30), read_event(&mut rd))
                    .await
                    .ok()?
                    .ok()?;
                if v["op"] == "ping" {
                    tx.try_send(json!({"op":"pong"})).ok()?;
                } else {
                    events.send(v).ok()?;
                }
            }
            #[allow(unreachable_code)]
            Some(())
        };
        let writer = async {
            while let Some(v) = rx.recv().await {
                if !matches!(
                    timeout(Duration::from_secs(8), write_event(&mut wr, &v)).await,
                    Ok(Ok(()))
                ) {
                    break;
                }
            }
        };
        tokio::select! {_ =reader=>{},_=writer=>{},_=end.changed()=>{}}
        let net = app.state::<Network>();
        let mut s = net.0.lock().unwrap();
        if s.generation == gen {
            app.state::<crate::audio::Audio>().reset();
            s.tx = None;
            s.stop = None;
            let _ = events.send(json!({"op":"down"}));
        }
    });
    Ok(())
}
