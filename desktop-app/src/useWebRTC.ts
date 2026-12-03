import { defaultKeys, preference, remember } from "./devices";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useSyncExternalStore } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  append,
  Entry,
  explain,
  limit,
  Member,
  Preset,
  Profile,
} from "./model";
import { attachSound, type AudioChoice } from "./rtc/processAudio";
import { capture } from "./rtc/media";
import { Peer, Signal } from "./rtc/peer";

type Phase = "lobby" | "connecting" | "room";
type State = {
  status: Phase;
  hotkeyIssues: boolean[];
  speakingAllowed: boolean;
  code: string;
  self: string;
  members: Member[];
  history: Entry[];
  streams: Record<string, MediaStream>;
  local: MediaStream | null;
  notice: string;
  picking: boolean;
  sending: boolean;
  profile: Profile;
  networks:Record<string,string>;
  invites: string[];
  ring: string;
  noise: boolean;
  noiseApplied: boolean | null;
  mic: boolean;
  muted: boolean;
  ptt: boolean;
};
type Wire = {
  networks?:Record<string,string>;
  invites?: string[];
  op: string;
  self?: string;
  member?: Member;
  members?: Member[];
  history?: Entry[];
  code?: string;
  id?: string;
  from?: string;
  entry?: Entry;
  data?: Signal;
  status?: string;

  servers?: RTCIceServer[];
  request?: number;
  error?: string | null;
};
const empty = (): State => ({
  status: "lobby",
  hotkeyIssues: [false, false, false],
  speakingAllowed: false,
  code: "",
  self: "",
  members: [],
  history: [],
  streams: {},
  local: null,
  notice: "",
  picking: false,
  sending: false,
  profile: { nickname: "", avatar: "" },

  networks:{}, invites: [],
  ring: "",
  noise: true,
  noiseApplied: null,
  mic: false,
  muted: false,
  ptt: false,
});
export class RoomSession {
  private state = empty();
  private inputId = preference("input");
  setHotkeyIssue(action: number, issue: boolean) {
    this.patch({hotkeyIssues: this.state.hotkeyIssues.map((v,i) => i === action ? issue : v)});
  }
  private listeners = new Set<() => void>();
  private peers = new Map<string, Peer>();
  private epoch = 0;
  private account = 0;
  private preset: Preset = "fluid";
  private micTrack: MediaStreamTrack | null = null;
  private releaseSound?: () => void;
  private held = false;
  private micPending = false;
  private ice: RTCIceServer[] = [];
  private serial = 0;
  private pending = new Map<number, (error?: string) => void>();
  private handles: UnlistenFn[] = [];
  snapshot = () => this.state;
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => {
      this.listeners.delete(f);
    };
  };
  private patch(part: Partial<State>) {
    this.state = { ...this.state, ...part };
    this.listeners.forEach((f) => f());
  }
  notify = (notice: string) => this.patch({ notice });
  private async post(data: {op: string} & Record<string, unknown>) {
    return invoke<void>("send_event", { data });
  }
  async action(op: string, fields: object = {}) {
    const request = ++this.serial;
    await new Promise<void>((resolve, reject) => {
      const finish = (e?: string) => {
        clearTimeout(timer);
        this.pending.delete(request);
        if (e) reject(Error(e));
        else resolve();
      };
      const timer = setTimeout(
        () => finish("O outro PC não confirmou a ação."),
        10000,
      );
      this.pending.set(request, finish);
      this.post({ op, ...fields, request }).catch((e) => finish(explain(e)));
    });
  }
  private entry = (e: Entry) =>
    this.patch({ history: append(this.state.history, e) });
  private name(id: string) {
    return this.state.members.find((m) => m.id === id)?.nickname || id;
  }
  private addFile(file: Blob, name: string, owner: string, token: string) {
    this.entry({
      id: "file:" + owner + ":" + token,
      time: Date.now(),
      kind: "file",
      text: "",
      author: this.name(owner),
      owner,
      name,
      file,
    });
  }
  async boot() {
    this.handles.push(await listen("mic-toggle", () => this.toggleMute()));
    this.handles.push(
      await listen<boolean>("mic-ptt", (e) => {
        this.held = e.payload;
        this.applyMic();
      }),
    );
    this.handles.push(await listen("screen-stop", () => this.stop()));
    const errors = await Promise.allSettled(defaultKeys.map((key, action) =>
      invoke("set_hotkey", {action, shortcut:localStorage.getItem("compartscreen-hotkey-"+action) ?? key})));
    this.patch({hotkeyIssues: errors.map(result => result.status === "rejected")});
    const settings = await invoke<{ ptt: boolean }>("settings", { ptt: null });
    this.patch({ ptt: settings.ptt, noise: localStorage.getItem("compartscreen-noise") !== "off" });
  }
  async open(profile: Profile, invite: string | null, port=47731, open=false) {
    if (this.state.status !== "lobby") return;
    this.patch({ status: "connecting", profile, notice: "" });
    const sequence = ++this.account;
    const events = new Channel<Wire>();
    events.onmessage = (v) => {
      if (sequence === this.account) this.receive(v);
    };
    try {
      await invoke("open_session", { profile, invite, events, port, open });
    } catch (error) {
      if (sequence === this.account) {
        this.resetRoom();
        this.patch({ status: "lobby", notice: explain(error) });
      }
    }
  }
  private end(notice: string) {
    this.account++;
    this.resetRoom();
    this.pending.forEach((f) => f("Conversa encerrada."));
    this.patch({ status: "lobby", invites: [], ring: "", notice });
  }
  async leave() {
    this.end("");
    await invoke("close_session");
  }
  async call() {
    if (!this.state.mic) await this.microphone();
    if (this.state.mic) await this.action("ring");
  }
  dismissRing() {
    this.patch({ ring: "" });
  }
  private resetRoom() {
    this.epoch++;
    this.releaseSound?.();
    this.releaseSound = undefined;
    this.held = false;
    this.micPending = false;
    this.micTrack?.stop();
    this.micTrack = null;
    this.state.local?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    this.peers.forEach((p) => p.close());
    this.peers.clear();
    if (this.state.code)
      void invoke("call_state", { active: false }).catch(() => {});
    this.patch({
      code: "",
      members: [],
      streams: {},
      local: null,
      history: [],
      picking: false,
          speakingAllowed: false,
      sending: false,
      mic: false,
      noiseApplied: null,
      muted: false,
    });
  }
  private peer(id: string) {
    if (id === this.state.self || this.peers.has(id)) return;
    this.peers.set(
      id,
      new Peer(
        this.state.self < id,
        {
          signal: (data) => {
            void this.post({ op: "signal", to: id, data }).catch((e) =>
              this.notify(explain(e)),
            );
          },
          local: () => ({
            stream: this.state.local,
            mic: this.state.members.find((m) => m.id === id)?.voice
              ? this.micTrack
              : null,
            preset: this.preset,
          }),
          stream: (stream) =>
            this.patch({ streams: { ...this.state.streams, [id]: stream } }),
          file: (file, name, token) => this.addFile(file, name, id, token),
          report: this.notify,
        },
        this.ice,
      ),
    );
  }
  private receive(v: Wire) {
    if (v.op === "ack") {
      if (v.request != null)
        this.pending.get(v.request)?.(v.error || undefined);
      else if (v.error) this.notify(v.error);
      return;
    }
    switch (v.op) {
      case "down":
        this.end("A conexão foi encerrada. Peça um convite atual para voltar.");
        break;
      case "ring":
        this.patch({ ring: this.name(v.from!) });
        break;
      case "joined":
        this.resetRoom();
        this.ice = v.servers || [];
        this.patch({
          status: "room",
          code: "direct",
          self: v.self!,
          members: v.members!,
          history: [],
          networks:v.networks||{}, invites: v.invites || [],
          notice: "",
        });
        void invoke("call_state", { active: true }).catch((e) =>
          this.notify(explain(e)),
        );
        v.members!.forEach((m) => this.peer(m.id));
        break;
      case "member": {
        const m = v.member!;
        this.patch({
          members: [...this.state.members.filter((x) => x.id !== m.id), m],
        });
        this.peer(m.id);
        void this.peers.get(m.id)?.sync();
        break;
      }
      case "gone": {
        const id = v.id!;
        this.peers.get(id)?.close();
        this.peers.delete(id);
        const streams = { ...this.state.streams };
        delete streams[id];
        this.patch({
          streams,
          members: this.state.members.filter((m) => m.id !== id),
        });
        break;
      }
      case "left":
        this.resetRoom();
        this.patch({ status: "lobby" });
        break;
      case "deleted":
        this.patch({ history: this.state.history.filter(e => e.id !== v.id) });
        break;
      case "entry":
        this.entry(v.entry!);
        break;
      case "signal":
        this.peers.get(v.from!)?.accept(v.data!);
        break;
    }
  }
  async chat(text: string) {
    try {
      await this.action("chat", { text });
      return true;
    } catch (e) {
      this.notify(explain(e));
      return false;
    }
  }
  async microphone() {
    if (!this.state.code || this.micPending) return;
    if (this.micTrack) {
      this.micTrack.stop();
      this.micTrack = null;
      this.held = false;
      this.patch({ mic: false, muted: false, noiseApplied: null });
      void this.post({ op: "voice", voice: false }).catch(() => {});
      this.peers.forEach((p) => p.sync());
      return;
    }
    const epoch = this.epoch;
    this.micPending = true;
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: this.inputId ? {exact:this.inputId} : undefined,
          echoCancellation: true,
          noiseSuppression: this.state.noise,
          autoGainControl: true,
        },
        video: false,
      });
      if (epoch !== this.epoch) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      const t = media.getAudioTracks()[0];
      if (!t) throw Error("Sem microfone.");
      this.micTrack = t;
      this.held = false;
      this.patch({ mic: true, muted: false, noiseApplied: t.getSettings().noiseSuppression ?? null });
      this.applyMic();
      void this.post({ op: "voice", voice: true }).catch((e) =>
        this.notify(explain(e)),
      );
      this.watchMic(t);
      this.peers.forEach((p) => p.sync());
    } finally {
      if (epoch === this.epoch) this.micPending = false;
    }
  }
  private watchMic(t: MediaStreamTrack) {
    t.onended = () => {
        if (this.micTrack === t) {
          this.micTrack = null;
          this.patch({ mic: false, noiseApplied: null });
          void this.post({ op: "voice", voice: false }).catch(() => {});
          this.peers.forEach((p) => p.sync());
        }
      };
  }
  async setInput(id: string) {
    await this.configureMic(this.state.noise, id);
    this.inputId = id;
    remember("input",id);
  }
  async setNoise(noise: boolean) {
    if (!navigator.mediaDevices?.getSupportedConstraints().noiseSuppression)
      throw Error("Esta versão do WebView2 não oferece supressão de ruído.");
    await this.configureMic(noise, this.inputId);
  }
  private async configureMic(noise: boolean, deviceId: string) {
    if (this.micPending) throw Error("Aguarde o microfone ligar.");
    const old = this.micTrack;
    if (old) {
      // Some WebView2 versions can only reconfigure voice processing at capture start.
      const epoch = this.epoch;
      this.micPending = true;
      try {
        const media = await navigator.mediaDevices.getUserMedia({audio:{
          deviceId: deviceId ? {exact: deviceId} : undefined,
          echoCancellation: true, autoGainControl: true, noiseSuppression: {exact: noise}
        }});
        const next = media.getAudioTracks()[0];
        if (!next) throw Error("Sem microfone.");
        if (epoch !== this.epoch || this.micTrack !== old) { next.stop(); return; }
        this.micTrack = next;
        this.patch({ noiseApplied: next.getSettings().noiseSuppression ?? null });
        this.watchMic(next);
        this.applyMic();
        old.onended = null;
        old.stop();
        this.peers.forEach(p => void p.sync());
      } finally { if (epoch === this.epoch) this.micPending = false; }
    }
    localStorage.setItem("compartscreen-noise", noise ? "on" : "off");
    this.patch({ noise });
  }
  resetHeld = () => { this.held = false; this.applyMic(); };
  private applyMic() {
    const enabled = !!this.micTrack && !this.state.muted && (!this.state.ptt || this.held);
    if (this.micTrack) this.micTrack.enabled = enabled;
    if (this.state.speakingAllowed !== enabled) this.patch({speakingAllowed: enabled});
  }
  toggleMute() {
    if (this.micTrack) {
      this.patch({ muted: !this.state.muted });
      this.applyMic();
    }
  }
  async setPtt(ptt: boolean) {
    await invoke("settings", { ptt, invite: null });
    this.resetHeld();
    this.patch({ ptt });
    this.applyMic();
  }
  async playVoices() {
    await Promise.all([...this.peers.values()].map((p) => p.playVoice()));
  }
  dispose() {
    this.end("");
    void invoke("close_session");
    this.handles.splice(0).forEach((f) => f());
  }
  async start(preset: Preset, audio: AudioChoice) {
    if (this.state.status !== "room" || this.state.picking || this.state.local)
      return;
    const epoch = this.epoch;
    this.patch({ picking: true, notice: "" });
    try {
      const stream = await capture(preset);
      // The Windows picker may minimize the application after choosing a source.
      void (async () => {
        const window = getCurrentWindow();
        if (await window.isMinimized()) await window.unminimize();
      })().catch(() => {});
      let release = () => {};
      let issue = "";
      if (epoch === this.epoch) {
        try { release = await attachSound(stream, audio, notice => {
          if (epoch === this.epoch) this.notify(notice);
        }); }
        catch (e) { issue = "Transmitindo somente a imagem. " + explain(e); }
      }
      if (epoch !== this.epoch) {
        release();
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      if (stream.getVideoTracks()[0].readyState === "ended") {
        release(); stream.getTracks().forEach(t => t.stop()); return;
      }
      this.releaseSound = release;
      this.preset = preset;
      stream.getVideoTracks()[0].onended = () => this.stop();
      this.patch({ local: stream });
      for (const peer of this.peers.values()) void peer.sync();
      await this.action("live", { live: true });
      if (issue) this.notify(issue);
    } catch (error) {
      if (epoch === this.epoch)
        this.notify("Captura não iniciada. " + explain(error));
    } finally {
      if (epoch === this.epoch) this.patch({ picking: false });
    }
  }
  stop() {
    if (!this.state.local) return;
    this.releaseSound?.();
    this.releaseSound = undefined;
    this.state.local.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    this.patch({ local: null });
    for (const peer of this.peers.values()) void peer.sync();
    void this.action("live", { live: false }).catch((e) =>
      this.notify(explain(e)),
    );
  }
  async sendFile(file: File) {
    if (this.state.sending) {
      this.notify("Aguarde o envio em andamento.");
      return;
    }
    if (file.size > limit) {
      this.notify("O limite por arquivo é 25 MiB.");
      return;
    }
    const token = crypto.randomUUID();
    const recipients = [...this.peers.entries()];
    if (!recipients.length) {
      this.notify("Entre com outra pessoa para enviar arquivos.");
      return;
    }
    const epoch = this.epoch;
    this.patch({ sending: true });
    try {
      const results = await Promise.allSettled(
        recipients.map(async ([, peer]) => {
          if (!peer.pipe?.ready) throw Error("Canal ainda indisponível.");
          await peer.pipe.send(file, token);
        }),
      );
      if (epoch !== this.epoch) return;
      const failed = recipients
        .filter((_, i) => results[i].status === "rejected")
        .map(([id]) => this.name(id));
      if (failed.length < recipients.length)
        this.addFile(file, file.name, this.state.self, token);
      if (failed.length)
        this.notify("Sem confirmação de " + failed.join(", ") + ".");
    } finally {
      if (epoch === this.epoch) this.patch({ sending: false });
    }
  }
}
export const session = new RoomSession();
export function useWebRTC() {
  return {
    session,
    state: useSyncExternalStore(session.subscribe, session.snapshot),
  };
}
export type RoomState = ReturnType<RoomSession["snapshot"]>;
