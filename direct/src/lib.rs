//! Temporary, invitation-only signaling and LAN STUN. Media runs in WebRTC.
mod room;
use anyhow::{bail, ensure, Context, Result};
use rand::{rngs::OsRng, RngCore};
use rcgen::generate_simple_self_signed;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    net::{Ipv4Addr, SocketAddrV4},
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    net::{TcpListener, TcpStream, UdpSocket},
    sync::{mpsc, watch, Semaphore},
    task::JoinSet,
    time::timeout,
};
use tokio_rustls::{
    rustls::{
        pki_types::{CertificateDer, PrivatePkcs8KeyDer, ServerName},
        ClientConfig, RootCertStore, ServerConfig,
    },
    TlsAcceptor, TlsConnector,
};
pub const PORT: u16 = 47731;
const MAX: usize = 256 * 1024;
const HELLO: Duration = Duration::from_secs(8);
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Profile {
    pub nickname: String,
    pub avatar: String,
}
impl Profile {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            !self.nickname.trim().is_empty()
                && self.nickname.chars().count() <= 32
                && !self.nickname.chars().any(char::is_control),
            "Escolha um apelido de 1 a 32 caracteres."
        );
        ensure!(
            self.avatar.is_empty()
                || (self.avatar.len() <= 24576
                    && self.avatar.starts_with("data:image/jpeg;base64,/9j/")),
            "Avatar inválido."
        );
        Ok(())
    }
}
async fn read_bytes(r: &mut (impl AsyncRead + Unpin), max: usize) -> Result<Vec<u8>> {
    let n = r.read_u32().await? as usize;
    ensure!((1..=max).contains(&n), "Tamanho inválido");
    let mut buf = vec![0; n];
    r.read_exact(&mut buf).await?;
    Ok(buf)
}
async fn write_bytes(w: &mut (impl AsyncWrite + Unpin), data: &[u8]) -> Result<()> {
    ensure!(data.len() <= MAX, "Evento muito grande");
    w.write_u32(data.len() as u32).await?;
    w.write_all(data).await?;
    w.flush().await?;
    Ok(())
}
pub async fn read_event(r: &mut (impl AsyncRead + Unpin)) -> Result<Value> {
    Ok(serde_json::from_slice(&read_bytes(r, MAX).await?)?)
}
pub async fn write_event(w: &mut (impl AsyncWrite + Unpin), v: &Value) -> Result<()> {
    write_bytes(w, &serde_json::to_vec(v)?).await
}
pub fn network_labels()->std::collections::BTreeMap<String,String>{
 if_addrs::get_if_addrs().unwrap_or_default().into_iter().map(|i|(i.ip().to_string(),i.name)).collect()
}
pub fn addresses() -> Vec<Ipv4Addr> {
    let mut ips: Vec<_> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|i| match i.ip() {
            std::net::IpAddr::V4(ip)
                if !ip.is_loopback() && !ip.is_link_local() && !ip.is_unspecified() =>
            {
                Some(ip)
            }
            _ => None,
        })
        .collect();
    ips.sort();
    ips.dedup();
    ips.sort_by_key(|ip| !ip.is_private());
    ips
}
fn fingerprint(cert: &[u8]) -> String {
    hex::encode(&Sha256::digest(cert)[..16])
}
pub struct Host {
    pub port: u16,
    pub key: String,
    _stop: watch::Sender<bool>,
}
impl Host {
    pub async fn start(port: u16) -> Result<Self> { Self::with_access(port,false).await }
 pub async fn with_access(port:u16, open:bool)->Result<Self>{
        let tcp = TcpListener::bind((Ipv4Addr::UNSPECIFIED, port))
            .await
            .context("Não foi possível abrir a porta TCP. Encerre outra sessão e tente de novo.")?;
        let port = tcp.local_addr()?.port();
        let udp = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, port))
            .await
            .context("Porta UDP ocupada. Encerre outra sessão e tente de novo.")?;
        let cert = generate_simple_self_signed(vec!["compartscreen.invalid".into()])?;
        let der = cert.cert.der().clone();
        let mut secret = [0u8; 16];
        OsRng.fill_bytes(&mut secret);
        let token = hex::encode(secret);
        let key = format!("{}.{}", fingerprint(&der), token);
        let tls = TlsAcceptor::from(Arc::new(
            ServerConfig::builder()
                .with_no_client_auth()
                .with_single_cert(
                    vec![der.clone()],
                    PrivatePkcs8KeyDer::from(cert.key_pair.serialize_der()).into(),
                )?,
        ));
        let (stop, mut quit) = watch::channel(false);
        let room = Arc::new(Mutex::new(room::Room::default()));
        let permits = Arc::new(Semaphore::new(24));
        tokio::spawn(async move {
            let mut jobs = JoinSet::new();
            jobs.spawn(stun(udp));
            let mut seq = 0u64;
            loop {
                tokio::select! {biased; _=quit.changed()=>break,Some(_)=jobs.join_next()=>{},a=tcp.accept()=>{
                let Ok((socket,_))=a else{break};let Ok(slot)=permits.clone().try_acquire_owned()else{continue};seq+=1;let id=seq.to_string();let tls=tls.clone();let cert=der.clone();let room=room.clone();let token=token.clone();
                jobs.spawn(async move{let _slot=slot;
                let result=timeout(HELLO,async{let mut socket=socket;socket.set_nodelay(true)?;write_bytes(&mut socket,&cert).await?;let mut conn=tls.accept(socket).await?;let hello:Value=serde_json::from_slice(&read_bytes(&mut conn,32*1024).await?)?;
                ensure!((open && hello["token"].as_str()==Some("")) || hello["token"].as_str()==Some(&token),"Chave inválida");let p:Profile=serde_json::from_value(hello["profile"].clone())?;p.validate()?;Ok::<_,anyhow::Error>((conn,p))}).await;
                if let Ok(Ok((mut conn,p)))=result {
                let (tx,mut rx)=mpsc::channel(128);let admission=room.lock().unwrap().join(&id,p,tx);
                if let Err(e)=admission{let _=write_event(&mut conn,&json!({"op":"denied","message":e.to_string()})).await;return;}
                let (mut rd,mut wr)=tokio::io::split(conn);let mut beats=tokio::time::interval(Duration::from_secs(10));let mut last=tokio::time::Instant::now();
                // A single reader owns each frame until completion; select cancellation cannot split frames.
                let read=async{let mut start=tokio::time::Instant::now();let mut count=0;loop{let v=read_event(&mut rd).await?;if start.elapsed()>Duration::from_secs(10){start=tokio::time::Instant::now();count=0;}count+=1;ensure!(count<=600,"Muitos eventos");room.lock().unwrap().command(&id,v)?;}#[allow(unreachable_code)] Ok::<(),anyhow::Error>(())};
                tokio::pin!(read);
                loop{tokio::select!{_= &mut read=>break, _=beats.tick()=>{if last.elapsed()>Duration::from_secs(35){break;}if !matches!(timeout(HELLO,write_event(&mut wr,&json!({"op":"ping"}))).await,Ok(Ok(()))){break;}},
                v=rx.recv()=>{let Some(v)=v else{break};if v["op"]=="heartbeat"{last=tokio::time::Instant::now();continue;}if !matches!(timeout(HELLO,write_event(&mut wr,&v)).await,Ok(Ok(()))){break;}}}}
                room.lock().unwrap().leave(&id);
                }
                });
                }}
            }
        });
        Ok(Self {
            port,
            key,
            _stop: stop,
        })
    }
}
pub async fn stun(socket: UdpSocket) {
    let mut b = [0; 1536];
    while let Ok((n, addr)) = socket.recv_from(&mut b).await {
        let std::net::SocketAddr::V4(a) = addr else {
            continue;
        };
        if n < 20
            || b[0..2] != [0, 1]
            || b[4..8] != [0x21, 0x12, 0xa4, 0x42]
            || usize::from(u16::from_be_bytes([b[2], b[3]])) + 20 != n
        {
            continue;
        }
        let mut out = [0u8; 32];
        out[..4].copy_from_slice(&[1, 1, 0, 12]);
        out[4..20].copy_from_slice(&b[4..20]);
        out[20..26].copy_from_slice(&[0, 32, 0, 8, 0, 1]);
        out[26..28].copy_from_slice(&(a.port() ^ 0x2112).to_be_bytes());
        out[28..].copy_from_slice(&(u32::from(*a.ip()) ^ 0x2112a442).to_be_bytes());
        let _ = socket.send_to(&out, addr).await;
    }
}
pub type Link = tokio_rustls::client::TlsStream<TcpStream>;
pub async fn dial(invite: &str, p: Profile) -> Result<(Link, Value, SocketAddrV4)> {
    p.validate()?;
    let (addr, key) = invite
        .trim()
        .split_once('#')
        .unwrap_or((invite.trim(),""));
    let addr: SocketAddrV4 = addr
        .parse()
        .or_else(|_| {
            addr.parse::<Ipv4Addr>()
                .map(|ip| SocketAddrV4::new(ip, PORT))
        })
        .context("Confira o IPv4 do amigo.")?;
    let (finger, token) = if invite.contains('#'){ let (finger,token)=key
        .split_once('.')
        .context("Chave incompleta. Copie o convite novamente.")?;
    ensure!(
        finger.len() == 32
            && token.len() == 32
            && key.bytes().all(|c| c == b'.' || c.is_ascii_hexdigit()),
        "Chave inválida."
    );
    (finger,token) }else{("","")};
    timeout(HELLO,async{let mut tcp=TcpStream::connect(addr).await.context("PC inacessível. Confira se a conversa está aberta e se os dois estão na mesma rede ou VPN.")?;tcp.set_nodelay(true)?;
 let cert=read_bytes(&mut tcp,4096).await?;ensure!(finger.is_empty() || fingerprint(&cert)==finger,"Este convite expirou. Peça o convite da conversa atual.");let mut roots=RootCertStore::empty();roots.add(CertificateDer::from(cert))?;
 let tls=ClientConfig::builder().with_root_certificates(roots).with_no_client_auth();let mut stream=TlsConnector::from(Arc::new(tls)).connect(ServerName::try_from("compartscreen.invalid")?,tcp).await?;
 write_event(&mut stream,&json!({"profile":p,"token":token})).await?;let ready=read_event(&mut stream).await.context("Chave recusada ou conversa encerrada.")?;
 if ready["op"]!="joined"{bail!("{}",ready["message"].as_str().unwrap_or("Entrada recusada"))}Ok((stream,ready,addr))}).await.context("O PC não respondeu em 8 segundos. Confira a rede, a permissão do firewall e o IP escolhido no convite.")?
}
