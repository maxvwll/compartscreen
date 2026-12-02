//! JSON-lines adapter for the headless browser integration test only.
use anyhow::{Context, Result};
use compartscreen_direct::{dial, read_event, write_event, Host, Profile};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, BufReader};
#[tokio::main]
async fn main() -> Result<()> {
    let mut stdin = BufReader::new(tokio::io::stdin()).lines();
    let hello: Value = serde_json::from_str(&stdin.next_line().await?.context("missing open")?)?;
    let p: Profile = serde_json::from_value(hello["profile"].clone())?;
    let host = if hello["invite"].is_null() {
        Some(Host::start(0).await?)
    } else {
        None
    };
    let target = host
        .as_ref()
        .map(|h| format!("127.0.0.1:{}#{}", h.port, h.key))
        .unwrap_or_else(|| hello["invite"].as_str().unwrap().into());
    let (stream, mut ready, addr) = dial(&target, p).await?;
    ready["invites"] = json!(if host.is_some() { vec![target] } else { vec![] });
    ready["servers"] = json!([{"urls":format!("stun:{addr}")}]);
    println!("{ready}");
    let (mut rd, mut wr) = tokio::io::split(stream);
    let (tx, mut rx) = tokio::sync::mpsc::channel(128);
    let reader = async {
        while let Ok(v) = read_event(&mut rd).await {
            if v["op"] == "ping" {
                let _ = tx.send(json!({"op":"pong"})).await;
            } else {
                println!("{v}");
            }
        }
    };
    let sender = async {
        while let Ok(Some(s)) = stdin.next_line().await {
            if let Ok(v) = serde_json::from_str::<Value>(&s) {
                if tx.send(v).await.is_err() {
                    break;
                }
            }
        }
    };
    let writer = async {
        while let Some(v) = rx.recv().await {
            if write_event(&mut wr, &v).await.is_err() {
                break;
            }
        }
    };
    tokio::select! {_=reader=>{},_=sender=>{},_=writer=>{}}
    Ok(())
}
