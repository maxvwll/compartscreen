use compartscreen_direct::{dial, read_event, write_event, Host, Profile};
use serde_json::json;
fn profile(name: &str) -> Profile {
    Profile {
        nickname: name.into(),
        avatar: String::new(),
    }
}
#[tokio::test]
async fn joins_via_ip_rejects_invalid_invites_and_delivers_chat() {
    let host = Host::start(0).await.unwrap();
    let addr = format!("127.0.0.1:{}#", host.port);
    let invite = format!("{addr}{}", host.key);
    let (mut a, ready, _) = dial(&invite, profile("Ana")).await.unwrap();
    assert_eq!(ready["members"].as_array().unwrap().len(), 1);
    let (mut b, ready, _) = dial(&invite, profile("Max")).await.unwrap();
    assert_eq!(ready["members"].as_array().unwrap().len(), 2);
    let (hash, _) = host.key.split_once('.').unwrap();
    assert!(
        dial(&format!("{addr}{hash}.{}", "0".repeat(32)), profile("Zé"))
            .await
            .is_err()
    );
    let other = Host::start(0).await.unwrap();
    assert!(dial(&format!("{addr}{}", other.key), profile("Zé"))
        .await
        .unwrap_err()
        .to_string()
        .contains("expirou"));
    write_event(&mut a, &json!({"op":"chat","text":"Olá"}))
        .await
        .unwrap();
    let joined = tokio::time::timeout(std::time::Duration::from_secs(3), async {
        loop {
            let v = read_event(&mut b).await.unwrap();
            if v["entry"]["text"] == "Olá" {
                break v;
            }
        }
    })
    .await
    .unwrap();
    assert_eq!(joined["entry"]["author"], "Ana");
    drop(host);
    tokio::time::timeout(std::time::Duration::from_secs(3), async {
        while read_event(&mut b).await.is_ok() {}
    })
    .await
    .unwrap();
}

#[tokio::test]
async fn address_only_requires_explicit_open_host() {
    let closed = Host::start(0).await.unwrap();
    let address = format!("127.0.0.1:{}", closed.port);
    assert!(dial(&address, profile("Visitante")).await.is_err());
    drop(closed);
    let host = Host::with_access(0, true).await.unwrap();
    let (_, ready, _) = dial(&format!("127.0.0.1:{}", host.port), profile("Visitante"))
        .await
        .unwrap();
    assert_eq!(ready["op"], "joined");
    assert!(Host::with_access(host.port, true).await.is_err());
}

#[tokio::test]
async fn sixteen_members_can_join_and_a_place_can_be_reused() {
    let host = Host::start(0).await.unwrap();
    let invite = format!("127.0.0.1:{}#{}", host.port, host.key);
    let mut members = Vec::new();
    for count in 1..=16 {
        let (stream, ready, _) = dial(&invite, profile("Jogador")).await.unwrap();
        assert_eq!(ready["members"].as_array().unwrap().len(), count);
        members.push(stream);
    }
    let error = dial(&invite, profile("Extra")).await.unwrap_err();
    assert!(error.to_string().contains("16 participantes"));
    members.pop();
    tokio::time::timeout(std::time::Duration::from_secs(3), async {
        loop {
            if dial(&invite, profile("Reserva")).await.is_ok() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
    })
    .await
    .unwrap();
}
