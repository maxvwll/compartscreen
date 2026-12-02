use super::Profile;
use anyhow::{bail, ensure, Result};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    time::{SystemTime, UNIX_EPOCH},
};
use tokio::sync::mpsc::Sender;
struct Member {
    profile: Profile,
    live: bool,
    voice: bool,
    tx: Sender<Value>,
}
impl Member {
    fn info(&self, id: &str) -> Value {
        json!({"id":id,"nickname":self.profile.nickname,"avatar":self.profile.avatar,"live":self.live,"voice":self.voice})
    }
}
#[derive(Default)]
pub(crate) struct Room {
    members: BTreeMap<String, Member>,
    seq: u64,
}
impl Room {
    pub fn join(&mut self, id: &str, p: Profile, tx: Sender<Value>) -> Result<()> {
        ensure!(
            self.members.len() < 16,
            "A conversa já tem 16 participantes."
        );
        let member = Member {
            profile: p,
            live: false,
            voice: false,
            tx,
        };
        let info = member.info(id);
        let mut list: Vec<_> = self.members.iter().map(|(k, m)| m.info(k)).collect();
        list.push(info.clone());
        member
            .tx
            .try_send(json!({"op":"joined","self":id,"members":list}))?;
        self.broadcast(json!({"op":"member","member":info}));
        self.members.insert(id.into(), member);
        self.entry(id, "entrou na conversa.", "system");
        Ok(())
    }
    pub fn leave(&mut self, id: &str) {
        if self.members.contains_key(id) {
            self.entry(id, "saiu da conversa.", "system");
            self.members.remove(id);
            self.broadcast(json!({"op":"gone","id":id}));
        }
    }
    fn broadcast(&self, v: Value) {
        for m in self.members.values() {
            let _ = m.tx.try_send(v.clone());
        }
    }
    fn entry(&mut self, id: &str, text: &str, kind: &str) {
        self.seq += 1;
        let n = &self.members[id].profile.nickname;
        let t = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        self.broadcast(json!({"op":"entry","entry":{"id":format!("{kind}:{id}:{}",self.seq),"owner":id,"time":t,"author":n,"kind":kind,"text":if kind=="system"{format!("{n} {text}")}else{text.to_string()}}}));
    }
    pub fn command(&mut self, id: &str, v: Value) -> Result<()> {
        match v["op"].as_str() {
            Some("pong") => self.members[id].tx.try_send(json!({"op":"heartbeat"}))?,
            Some("signal") => {
                let dest = v["to"].as_str().unwrap_or("");
                if dest != id {
                    if let Some(peer) = self.members.get(dest) {
                        peer.tx
                            .try_send(json!({"op":"signal","from":id,"data":v["data"]}))?;
                    }
                }
            }
            Some("ring") => {
                for (other, m) in &self.members {
                    if other != id {
                        let _ = m.tx.try_send(json!({"op":"ring","from":id}));
                    }
                }
            }
            Some("voice") => {
                let m = self.members.get_mut(id).unwrap();
                m.voice = v["voice"].as_bool().unwrap_or(false);
                let info = m.info(id);
                self.broadcast(json!({"op":"member","member":info}));
            }
            Some("live") => {
                let flag = v["live"].as_bool().unwrap_or(false);
                let m = self.members.get_mut(id).unwrap();
                m.live = flag;
                let info = m.info(id);
                self.broadcast(json!({"op":"member","member":info}));
            }
            Some("delete") => {
                let target = v["id"].as_str().unwrap_or("");
                let mut parts = target.split(':');
                let allowed = matches!(parts.next(), Some("text" | "file"))
                    && parts.next() == Some(id)
                    && parts.next().is_some_and(|s| {
                        !s.is_empty()
                            && s.len() <= 64
                            && s.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-')
                    })
                    && parts.next().is_none();
                ensure!(allowed, "Somente o autor pode apagar a mensagem.");
                self.broadcast(json!({"op":"deleted","id":target}));
            }
            Some("chat") => {
                let txt = v["text"].as_str().unwrap_or("").trim();
                ensure!(
                    !txt.is_empty() && txt.chars().count() <= 4000,
                    "Mensagem inválida"
                );
                self.entry(id, txt, "text");
            }
            _ => bail!("Evento inválido"),
        }
        if let Some(i) = v["request"].as_u64() {
            self.members[id]
                .tx
                .try_send(json!({"op":"ack","request":i}))?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn deletion_uses_connection_identity_even_with_identical_names() {
        let mut room = Room::default();
        let p = Profile {
            nickname: "Alex".into(),
            avatar: String::new(),
        };
        let (a, _a) = tokio::sync::mpsc::channel(16);
        let (b, mut events) = tokio::sync::mpsc::channel(16);
        room.join("1", p.clone(), a).unwrap();
        room.join("2", p, b).unwrap();
        room.command("1", json!({"op":"chat","text":"teste"}))
            .unwrap();
        let mut message = Value::Null;
        while let Ok(e) = events.try_recv() {
            if e["entry"]["text"] == "teste" {
                message = e["entry"]["id"].clone();
            }
        }
        assert!(message.is_string());
        let delete = json!({"op":"delete","id":message});
        assert!(room.command("2", delete.clone()).is_err());
        assert!(room
            .command("1", json!({"op":"delete","id":"system:1:1"}))
            .is_err());
        room.command("1", delete).unwrap();
        assert_eq!(
            events.try_recv().unwrap(),
            json!({"op":"deleted","id":message})
        );
    }
}
