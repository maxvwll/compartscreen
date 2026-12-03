// A fault in the Windows process-loopback path must not close the call.
use super::capture;
use std::{
    cell::RefCell,
    io::{self, Write},
    process::Stdio,
};
use tokio::{
    io::{AsyncRead, AsyncReadExt},
    process::Command,
    sync::{mpsc, oneshot},
};

const WORKER: &str = "--audio-capture-worker";
const ERROR_FRAME: u32 = u32::MAX;
const STOPPED: &str =
    "A captura de áudio foi interrompida. Tente outra fonte ou Somente imagem.";

pub fn entry() -> Option<i32> {
    let mut args = std::env::args_os().skip(1);
    if args.next()?.as_os_str() != WORKER {
        return None;
    }
    let pid = args.next().and_then(|s| s.to_str()?.parse::<u32>().ok());
    let include = match args.next().as_deref().and_then(|s|s.to_str()) {
        Some("include") => true,
        Some("exclude") => false,
        _ => return Some(2),
    };
    let Some(pid) = pid.filter(|n| *n != 0 && args.next().is_none()) else {
        return Some(2);
    };
    // An inherited pipe stays available even for the Windows GUI subsystem.
    let output = RefCell::new(io::BufWriter::new(io::stdout().lock()));
    let started = std::cell::Cell::new(false);
    let status = capture::run(
        pid,
        include,
        || {
            started.set(true);
            let mut pipe = output.borrow_mut();
            pipe.write_all(&0i32.to_le_bytes())
                .and_then(|_| pipe.flush())
                .is_ok()
        },
        |pcm| {
            let mut pipe = output.borrow_mut();
            pipe.write_all(&(pcm.len() as u32).to_le_bytes())
                .and_then(|_| pipe.write_all(&pcm))
                .and_then(|_| pipe.flush())
                .is_ok()
        },
        || false,
    );
    if let Err(error) = status {
        let mut pipe = output.borrow_mut();
        if started.get() {
            let _ = pipe.write_all(&ERROR_FRAME.to_le_bytes());
        }
        let _ = pipe.write_all(&error.code().0.to_le_bytes()).and_then(|_| pipe.flush());
        Some(1)
    } else {
        Some(0)
    }
}

pub async fn receive(
    root: u32,
    include: bool,
    tx: mpsc::Sender<Result<Vec<u8>, String>>,
    ready: oneshot::Sender<Result<(), String>>,
) {
    let mut initialized = Some(ready);
    let result = tokio::select! {
        _ = tx.closed() => Ok(()),
        result = read_worker(root, include, &tx, &mut initialized) => result
    };
    if let Err(error) = result {
        log::warn!("WASAPI: {error}");
        if let Some(reply) = initialized {
            let _ = reply.send(Err(error));
        } else {
            let _ = tx.send(Err(error)).await;
        }
    }
}

async fn read_worker(
    root: u32,
    include: bool,
    tx: &mpsc::Sender<Result<Vec<u8>, String>>,
    ready: &mut Option<oneshot::Sender<Result<(), String>>>,
) -> Result<(), String> {
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let mut child = Command::new(std::env::current_exe().map_err(|e| e.to_string())?)
        .arg(WORKER)
        .arg(root.to_string())
        .arg(if include { "include" } else { "exclude" })
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Não foi possível abrir o processo de captura: {e}"))?;
    let mut pipe = child.stdout.take().ok_or(STOPPED)?;
    let status = match pipe.read_i32_le().await {
        Ok(code) => code,
        Err(_) => {
            let code = child.wait().await.ok().and_then(|s| s.code());
            return Err(match code {
                Some(code) => format!("O processo de áudio encerrou ao iniciar (0x{code:08X})."),
                None => STOPPED.to_owned(),
            });
        }
    };
    if status != 0 {
        return Err(capture::error_message(status));
    }
    if !ready.take().is_some_and(|r| r.send(Ok(())).is_ok()) {
        return Ok(());
    }
    receive_pcm(&mut pipe, tx).await.map_err(|e| match e.raw_os_error() {
        Some(code) => format!("Captura interrompida pelo Windows (0x{code:08X})."),
        None => STOPPED.to_owned(),
    })
}

async fn receive_pcm(
    pipe: &mut (impl AsyncRead + Unpin),
    tx: &mpsc::Sender<Result<Vec<u8>, String>>,
) -> io::Result<()> {
    loop {
        let len = pipe.read_u32_le().await? as usize;
        if len == 0 {
            continue;
        }
        if len == ERROR_FRAME as usize {
            return Err(io::Error::from_raw_os_error(pipe.read_i32_le().await?));
        }
        if len > capture::PACKET_LIMIT || len % 4 != 0 {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let mut pcm = vec![0; len];
        pipe.read_exact(&mut pcm).await?;
        if let Err(mpsc::error::TrySendError::Closed(_)) = tx.try_send(Ok(pcm)) {
            return Ok(());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::AsyncWriteExt;

    #[tokio::test]
    async fn abrupt_eof_preserves_completed_audio_and_reports_failure() {
        let (mut writer, mut reader) = tokio::io::duplex(64);
        let (tx, mut rx) = mpsc::channel(1);
        writer.write_u32_le(0).await.unwrap();
        writer.write_u32_le(4).await.unwrap();
        writer.write_all(&[1, 2, 3, 4]).await.unwrap();
        writer.write_u32_le(8).await.unwrap();
        writer.write_all(&[1, 2]).await.unwrap();
        drop(writer);

        assert_eq!(
            receive_pcm(&mut reader, &tx).await.unwrap_err().kind(),
            io::ErrorKind::UnexpectedEof
        );
        assert_eq!(rx.try_recv().unwrap().unwrap(), [1, 2, 3, 4]);
        assert!(rx.try_recv().is_err());
    }
}
