import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  AudioLines,
  Check,
  ChevronRight,
  Copy,
  Headphones,
  Link2,
  LogOut,
  Maximize,
  MessageSquare,
  Mic,
  MicOff,
  Minus,
  MonitorUp,
  Phone,
  PhoneOff,
  Radio,
  Settings2,
  Users,
  X,
} from "lucide-react";
import { useWebRTC } from "./useWebRTC";
import { Avatar, Brand, Modal } from "./components/common";
import { ProfileModal } from "./components/ProfileModal";
import { ChatPanel } from "./components/ChatPanel";
import { ShareSound } from "./components/ShareSound";
import type { AudioChoice } from "./rtc/processAudio";
import { VideoStage } from "./components/VideoStage";
import { presets, explain, type Preset, type Profile } from "./model";
import "./style.css";
import "./compartscreen.css";

function loadProfile(): Profile {
  try {
    const p = JSON.parse(localStorage.getItem("compartscreen-profile") || "null");
    if (p && typeof p.nickname === "string" && typeof p.avatar === "string")
      return p;
  } catch {}
  return { nickname: "", avatar: "" };
}
function App() {
  const { session, state: s } = useWebRTC();
  const [profile, setProfile] = useState(loadProfile);
  const [mode, setMode] = useState<"home" | "join">("home"),
    [address, addr] = useState(""),
    [key, setKey] = useState("");
  const [dialog, show] = useState<
      "share" | "invite" | "profile" | "audio" | null
    >(null),
    [selected, select] = useState(0),
    [copied, copyState] = useState(false);
  const [preset, setPreset] = useState<Preset>("light"),
    [sound, setSound] = useState<AudioChoice>({mode:"none",pids:[]}),
    [focus, setFocus] = useState<string | null>(null);
  const [theater, theatre] = useState(false),
    [chat, setChat] = useState(true);
  const [port,setPort]=useState("47731"),[direct,setDirect]=useState(false);
  const room = s.status === "room",
    working = s.status === "connecting",
    host = !!s.invites.length;
  const live = s.members.some((m) => m.live) || !!s.local;
  const run = (p: Promise<unknown>) =>
    void p.catch((e) => session.notify(explain(e)));
  useEffect(() => {
    void session.boot().catch((e) => session.notify(explain(e)));
    return () => session.dispose();
  }, [session]);
  useEffect(() => {
    if (!room) {
      show(null);
      select(0);
      setFocus(null);
      theatre(false);
      setChat(true);
      copyState(false);
    }
  }, [room]);
  useEffect(() => {
    if (!room) return;
    const paste = (e: ClipboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      const f = Array.from(e.clipboardData?.items || [])
        .find((i) => i.kind === "file")
        ?.getAsFile();
      if (f) {
        e.preventDefault();
        void session.sendFile(f);
      }
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [room, session]);
  function save(p: Profile) {
    const clean = { ...p, nickname: p.nickname.trim() };
    setProfile(clean);
    try {
      localStorage.setItem("compartscreen-profile", JSON.stringify(clean));
    } catch {
      session.notify("O perfil ficará disponível apenas nesta abertura.");
    }
    return clean;
  }
  async function open(create: boolean) {
    const p = save(profile);
    if (!p.nickname) {
      session.notify("Escolha um apelido para seus amigos reconhecerem você.");
      document.getElementById("nickname")?.focus();
      return;
    }
    const target = address.trim();
    if (!create && !target) {
      session.notify("Cole o convite que seu amigo enviou.");
      return;
    }
    await session.open(
      p,
      create ? null : target.includes("#") || !key.trim() ? target : target + "#" + key.trim(), Number(port), direct,
    );
  }
  useEffect(() => {
    if (!room) return;
    addr("");
    setKey("");
    setMode("home");
    if (host) {
      show("invite");
      copyState(false);
    }
  }, [room, host]);
  const invite = s.invites[selected] || s.invites[0] || "";
  async function copy() {
    try {
      await navigator.clipboard.writeText(invite);
      copyState(true);
    } catch {
      session.notify("Selecione o convite e copie com Ctrl+C.");
    }
  }
  const openShare = () => { setSound({mode:"none",pids:[]}); show("share"); };
  const circle = (p: Profile) => <Avatar profile={p} />;
  const people = s.members.filter((m) => m.id !== s.self);
  return (
    <div className="app">
      <header className="titlebar">
        <div data-tauri-drag-region className="drag">
          <Brand />
        </div>
        <div className="window-actions">
          <button
            aria-label="Minimizar"
            onClick={() => run(getCurrentWindow().minimize())}
          >
            <Minus />
          </button>
          <button
            aria-label="Maximizar"
            onClick={() => run(getCurrentWindow().toggleMaximize())}
          >
            <Maximize />
          </button>
          <button
            aria-label="Fechar janela"
            onClick={() => run(getCurrentWindow().close())}
          >
            <X />
          </button>
        </div>
      </header>
      <div
        className={"workspace " + (theater && room && live ? "theatre" : "")}
      >
        <aside className="rail">
          <div className="rail-title">
            <Radio size={17} /> Espaço pessoal
          </div>
          <button
            className="nav-item current"
            onClick={() => {
              if (!room) setMode("home");
              else setChat(true);
            }}
          >
            <MessageSquare size={18} />
            {room ? "Conversa atual" : "Conversas"}
          </button>
          {room && (
            <>
              <h3>
                Participantes <span>{s.members.length}</span>
              </h3>
              {s.members.map((m) => (
                <div className="member" key={m.id}>
                  {circle(m)}
                  <strong>{m.nickname}</strong>
                  {m.id === s.self && <small>você</small>}
                  {m.voice && <Mic size={13} aria-label="Na chamada" />}
                  {m.live && (
                    <button className="onair" onClick={() => setFocus(m.id)}>
                      AO VIVO
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
          <div className="myself">
            {circle(profile)}
            <div>
              <strong>{profile.nickname || "Meu perfil"}</strong>
              <small>{room ? "Na conversa" : "Neste dispositivo"}</small>
            </div>
            {!room && (
              <button
                title="Editar perfil"
                aria-label="Editar perfil"
                onClick={() => show("profile")}
              >
                <Settings2 size={17} />
              </button>
            )}
          </div>
        </aside>
        <main className="desk">
          <header className="desk-head">
            <div className="room-symbol">
              {room ? <Users /> : <MessageSquare />}
            </div>
            <div>
              <h1>
                {room
                  ? people.length === 1
                    ? people[0].nickname
                    : "Conversa do grupo"
                  : "Conversas"}
              </h1>
              <small>
                {room
                  ? s.members.length + " na conversa"
                  : "Chamadas e compartilhamento de tela"}
              </small>
            </div>
            {room && (
              <div className="top-actions">
                <button
                  disabled={!people.length && !s.mic}
                  onClick={() =>
                    run(s.mic ? session.microphone() : session.call())
                  }
                >
                  {s.mic ? <PhoneOff /> : <Phone />}
                  {s.mic ? "Desligar voz" : "Ligar"}
                </button>
                <button
                  className={s.local ? "stop" : "accent"}
                  disabled={s.picking}
                  onClick={() => (s.local ? session.stop() : openShare())}
                >
                  <MonitorUp />
                  {s.local ? "Parar tela" : "Transmitir tela"}
                </button>
                <button
                  aria-label="Opções de áudio"
                  title="Opções de áudio"
                  onClick={() => show("audio")}
                >
                  <Headphones />
                </button>
              </div>
            )}
          </header>
          {!room ? (
            <div className="welcome">
              <div className="welcome-inner">
                <div className="app-sign">
                  <AudioLines size={31} />
                </div>
                <h2>
                  {working
                    ? "Conectando…"
                    : mode === "join"
                      ? "Entrar na conversa"
                      : "Com quem você vai falar?"}
                </h2>
                {working ? (
                  <>
                    <p>
                      Procurando o outro PC. A tentativa leva até oito segundos.
                    </p>
                    <button onClick={() => run(session.leave())}>
                      Cancelar
                    </button>
                  </>
                ) : (
                  <>
                    <p>
                      {mode === "join"
                        ? "Cole o convite que recebeu e entre com seu apelido."
                        : "Abra uma conversa para convidar alguém ou entre pelo convite de um amigo."}
                    </p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        run(open(mode === "home"));
                      }}
                    >
                      <label htmlFor="nickname">Seu apelido</label>
                      <input
                        id="nickname"
                        required
                        maxLength={32}
                        value={profile.nickname}
                        placeholder="Como seus amigos te chamam?"
                        onChange={(e) =>
                          setProfile({ ...profile, nickname: e.target.value })
                        }
                      />
                      {mode === "join" && (
                        <>
                          <label htmlFor="invite">Convite ou IP do amigo</label>
                          <input
                            id="invite"
                            autoFocus
                            autoComplete="off"
                            value={address}
                            required
                            onChange={(e) => addr(e.target.value)}
                            placeholder="Cole o convite completo"
                          />
                          {address.trim() && !address.includes("#") && (
                            <>
                              <label htmlFor="key">Chave (opcional)</label>
                              <input
                                id="key"
                                value={key}
                                onChange={(e) => setKey(e.target.value)}
                                placeholder="Parte do convite depois de #"
                              />
                            </>
                          )}
                        </>
                      )}
                      {mode==="home"&&<details><summary>Opções da conversa</summary><label>Porta<input type="number" min="1" max="65535" required value={port} onChange={e=>setPort(e.target.value)}/></label><label className="check"><input type="checkbox" checked={direct} onChange={e=>setDirect(e.target.checked)}/>Entrar só com IP e porta</label><small>Use em uma rede de confiança. Qualquer pessoa que alcance esta porta poderá entrar.</small></details>}
                      <button className="accent wide" type="submit">
                        {mode === "home" ? (
                          <Users size={17} />
                        ) : (
                          <Link2 size={17} />
                        )}{" "}
                        {mode === "home" ? "Criar conversa" : "Conectar"}
                      </button>
                    </form>
                    <button
                      className="wide quiet"
                      onClick={() => {
                        session.notify("");
                        setMode(mode === "home" ? "join" : "home");
                      }}
                    >
                      {mode === "home" ? "Tenho um convite" : "Voltar"}
                      <ChevronRight size={16} />
                    </button>
                    <details>
                      <summary>Estamos em casas diferentes</summary>
                      <p>
                        Conectem os PCs a uma rede privada virtual em comum.
                        Quem cria escolhe o IP da VPN no convite. Na mesma rede
                        Wi-Fi, usem o IP local.
                      </p>
                    </details>
                  </>
                )}
              </div>
            </div>
          ) : (
            <>
              {host && (
                <div className="invite-strip">
                  <Link2 size={15} />
                  <span>
                    {people.length
                      ? "Adicionar outra pessoa"
                      : "Conversa aberta. Envie o convite ao seu amigo."}
                  </span>
                  <button
                    onClick={() => {
                      copyState(false);
                      show("invite");
                    }}
                  >
                    Convidar
                  </button>
                </div>
              )}
              {s.ring && (
                <div className="invite-strip">
                  <Phone size={15} />
                  {s.ring} está ligando.
                  <button
                    onClick={() => {
                      session.dismissRing();
                      run(s.mic ? session.playVoices() : session.microphone());
                    }}
                  >
                    Atender
                  </button>
                  <button onClick={() => session.dismissRing()}>
                    Dispensar
                  </button>
                </div>
              )}
              <div className={"conversation " + (live ? "watch" : "")}>
                {live && (
                  <VideoStage
                    state={s}
                    focus={focus}
                    reset={() => setFocus(null)}
                    theater={theater}
                    toggle={() => theatre(!theater)}
                    start={openShare}
                    report={session.notify}
                  />
                )}
                {(!theater || !live) && (chat || !live) ? (
                  <ChatPanel
                    self={s.self}
                    remove={id => run(session.action("delete", { id }))}
                    history={s.history}
                    sending={s.sending}
                    hide={live ? () => setChat(false) : undefined}
                    send={(t) => session.chat(t)}
                    attach={(f) => void session.sendFile(f)}
                    report={session.notify}
                  />
                ) : (
                  !theater && (
                    <button className="chat-tab" onClick={() => setChat(true)}>
                      Abrir chat
                    </button>
                  )
                )}
              </div>
              <footer className="call-foot">
                {s.mic ? <Mic size={16} /> : <MicOff size={16} />}
                <span>
                  {s.mic
                    ? s.muted
                      ? "Microfone mutado"
                      : "Microfone ativo"
                    : "Microfone desligado"}
                </span>
                {s.mic && (
                  <button onClick={() => session.toggleMute()}>
                    {s.muted ? "Desmutar" : "Mutar"}
                  </button>
                )}
                <button className="exit" onClick={() => run(session.leave())}>
                  <LogOut size={15} /> Sair da conversa
                </button>
              </footer>
            </>
          )}
        </main>
      </div>
      {dialog === "invite" && room && (
        <Modal title="Convidar amigos" close={() => show(null)}>
          <p>
            Envie este convite em uma mensagem privada. Ele funciona enquanto
            esta conversa estiver aberta.
          </p>
          <details className="invite-network" open={s.invites.length>1}>
            <summary>
              {s.invites.length > 1 ? "Escolher rede · " : "Rede · "}
              {invite.split(":")[0]}
            </summary>
            <label>
              Endereço do anfitrião
              <select
                value={selected}
                onChange={(e) => {
                  select(+e.target.value);
                  copyState(false);
                }}
              >
                {s.invites.map((item, i) => (
                  <option key={item} value={i}>
                    {s.networks[item.split(":")[0]] || "Rede"} · {item.split(":")[0]}
                  </option>
                ))}
              </select>
            </label>
          </details>
          <small>
            Na mesma rede, copie o convite abaixo. Em casas diferentes, escolha
            o adaptador Radmin VPN, Hamachi ou outra VPN usada pelos dois. A porta escolhida já vai no convite.
          </small>
          <input
            aria-label="Convite da conversa"
            value={invite}
            readOnly
            onFocus={(e) => e.target.select()}
          />
          <button className="accent wide" onClick={copy}>
            {copied ? <Check /> : <Copy />}
            {copied ? "Convite copiado" : "Copiar convite"}
          </button>
        </Modal>
      )}
      {dialog === "share" && room && (
        <Modal title="Transmitir tela" close={() => show(null)}>
          <label>
            Qualidade
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value as Preset)}
            >
              {Object.entries(presets).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <ShareSound value={sound} change={setSound}/>
          <button
            disabled={sound.mode === "apps" && !sound.pids.length}
            className="accent wide"
            onClick={() => {
              show(null);
              void session.start(preset, sound);
            }}
          >
            <MonitorUp />
            Escolher tela ou janela
          </button>
        </Modal>
      )}
      {dialog === "audio" && room && (
        <Modal title="Áudio da conversa" close={() => show(null)}>
          {s.notice && <p role="status">{s.notice}</p>}
          <label className="check"><input type="checkbox" checked={s.noise}
            onChange={e => run(session.setNoise(e.target.checked))}/>Suprimir ruído do microfone</label>
          <label className="check">
            <input
              type="checkbox"
              checked={s.ptt}
              onChange={(e) => run(session.setPtt(e.target.checked))}
            />
            Pressionar para falar
          </label>
          <p>
            Segure Ctrl+Shift+Espaço para falar. Ctrl+Shift+M alterna o mute.
          </p>
          <button onClick={() => run(session.playVoices())}>
            Reproduzir vozes
          </button>
        </Modal>
      )}
      {dialog === "profile" && (
        <ProfileModal
          profile={profile}
          close={() => show(null)}
          save={async (p) => {
            save(p);
          }}
        />
      )}
      {s.notice && (
        <div role="status" className="notice">
          {s.notice}
          <button
            aria-label="Dispensar aviso"
            onClick={() => session.notify("")}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
