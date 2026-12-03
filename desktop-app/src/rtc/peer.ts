import { routeAudio } from "../devices";
import { explain, Preset } from "../model";
import { FilePipe, FileReceipt } from "./files";
import { preferOpus, stereo, targetRate, tune } from "./media";

export type Signal = {
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  renew?: boolean;
  negotiate?: boolean;
};
type Callbacks = {
  signal: (data: Signal) => void;
  stream: (media: MediaStream) => void;
  file: FileReceipt;
  report: (text: string) => void;
  local: () => {
    stream: MediaStream | null;
    mic: MediaStreamTrack | null;
    preset: Preset;
  };
};

export class Peer {
  private pc: RTCPeerConnection;
  private voice = new Audio();
  private media = new MediaStream();
  private pendingIce: RTCIceCandidateInit[] = [];
  private queue = Promise.resolve();
  private needsOffer = false;
  private restart = false;
  private closed = false;
  private recovery?: ReturnType<typeof setTimeout>;
  private attempts = 0;
  pipe?: FilePipe;

  constructor(
    private offerer: boolean,
    private cb: Callbacks,
    servers: RTCIceServer[],
    playIncomingVoice = true,
  ) {
    window.addEventListener("compartscreen-output", this.onOutput);
    const pc = (this.pc = new RTCPeerConnection({
      iceServers: servers,
      bundlePolicy: "max-bundle",
    }));
    // Exactly one offerer per pair. The other peer requests renegotiation;
    // simultaneous shares cannot produce competing offers.
    pc.onnegotiationneeded = () => {
      if (offerer) this.requestOffer();
      else if (pc.remoteDescription) cb.signal({ negotiate: true });
    };
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) cb.signal({ candidate: candidate.toJSON() });
    };
    pc.ontrack = ({ track, transceiver }) => {
      if (pc.getTransceivers().indexOf(transceiver) === 2) {
        this.voice.muted = !playIncomingVoice;
        this.voice.srcObject = new MediaStream([track]);
        void this.updateOutput().catch(error => cb.report(explain(error))).then(() => this.voice.play())
          .catch(error => {
            if (this.closed) return;
            if (error?.name !== "NotAllowedError") {
              cb.report(explain(error));
              return;
            }
            cb.report("Clique na janela ou pressione uma tecla para ouvir a chamada.");
            window.addEventListener("click", this.resumeVoice, true);
            window.addEventListener("keydown", this.resumeVoice, true);
          });
        return;
      }
      if (!this.media.getTrackById(track.id)) this.media.addTrack(track);
      cb.stream(this.media);
    };
    pc.ondatachannel = ({ channel }) => {
      if (channel.label === "files" && !this.pipe)
        this.pipe = new FilePipe(channel, cb.file, cb.report);
      else channel.close();
    };
    pc.oniceconnectionstatechange = () => {
      clearTimeout(this.recovery);
      if (["connected", "completed"].includes(pc.iceConnectionState))
        this.attempts = 0;
      if (["disconnected", "failed"].includes(pc.iceConnectionState))
        this.armRecovery();
    };
    if (offerer) {
      pc.addTransceiver("video", { direction: "sendrecv" });
      preferOpus(pc.addTransceiver("audio", { direction: "sendrecv" }));
      pc.addTransceiver("audio", { direction: "sendrecv" });
      this.pipe = new FilePipe(
        pc.createDataChannel("files", { ordered: true }),
        cb.file,
        cb.report,
      );
    }
  }
  private armRecovery() {
    this.recovery = setTimeout(
      () => {
        if (
          this.closed ||
          ["connected", "completed"].includes(this.pc.iceConnectionState)
        )
          return;
        if (++this.attempts > 2) {
          this.cb.report(
            "Conexão P2P indisponível. Confira a rede dos dois PCs.",
          );
          return;
        }
        if (this.offerer) this.requestOffer(true);
        else this.cb.signal({ renew: true });
        this.armRecovery();
      },
      this.attempts === 0 ? 3500 : 10000,
    );
  }
  private enqueue(job: () => Promise<void>) {
    this.queue = this.queue
      .then(async () => {
        if (!this.closed) await job();
      })
      .catch((error) => {
        if (!this.closed) this.cb.report("WebRTC: " + explain(error));
      });
    return this.queue;
  }
  private requestOffer(restart = false) {
    this.needsOffer = true;
    this.restart ||= restart;
    void this.enqueue(async () => {
      if (!this.needsOffer || this.pc.signalingState !== "stable") return;
      this.needsOffer = false;
      const offer = await this.pc.createOffer({ iceRestart: this.restart });
      this.restart = false;
      await this.pc.setLocalDescription(offer);
      this.cb.signal({ description: offer });
    });
  }
  accept(data: Signal) {
    void this.enqueue(async () => {
      const pc = this.pc;
      if (data.renew || data.negotiate) {
        if (this.offerer) this.requestOffer(!!data.renew);
        return;
      }
      if (data.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
        else if (this.pendingIce.length < 128)
          this.pendingIce.push(data.candidate);
        return;
      }
      const desc = data.description;
      if (!desc || desc.type !== (this.offerer ? "answer" : "offer")) return;
      let audioCount = 0;
      const sdp = (desc.sdp || "")
        .split(/(?=^m=)/m)
        .map((section) =>
          section.startsWith("m=audio ") && ++audioCount === 1
            ? stereo({ type: desc.type, sdp: section }).sdp
            : section,
        )
        .join("");
      await pc.setRemoteDescription({ type: desc.type, sdp });
      for (const ice of this.pendingIce.splice(0))
        await pc.addIceCandidate(ice);
      if (desc.type === "offer") {
        for (const trx of pc.getTransceivers()) {
          trx.direction = "sendrecv";
          if (trx.receiver.track.kind === "audio") preferOpus(trx);
        }
        // Answer even if the current track exceeds the previous envelope.
        // Both roles update their senders once the new descriptions are stable.
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.cb.signal({ description: answer });
      }
      await this.attach();
      if (this.offerer && this.needsOffer) this.requestOffer();
    });
  }
  private async attach() {
    const { stream, preset, mic } = this.cb.local();
    for (const [i, trx] of this.pc.getTransceivers().entries()) {
      const kind = trx.receiver.track.kind;
      const track =
        i === 2
          ? mic
          : stream?.getTracks().find((t) => t.kind === kind) || null;
      if (trx.sender.track !== track) await trx.sender.replaceTrack(track);
      if (track && this.pc.signalingState === "stable") {
        try {
          await tune(
            trx.sender,
            i === 2 ? 48000 : kind === "audio" ? 192000 : targetRate(preset),
          );
        } catch {
          /* Some WebKit versions leave send parameters read-only. */
        }
      }
    }
  }
  sync() {
    return this.enqueue(async () => {
      try {
        await this.attach();
      } catch (error) {
        if (
          !(error instanceof DOMException) ||
          error.name !== "InvalidModificationError"
        )
          throw error;
        // Retry attachment after refreshing the negotiated media envelope.
        if (this.offerer) this.requestOffer();
        else this.cb.signal({ negotiate: true });
      }
    });
  }
  configure(servers: RTCIceServer[]) {
    this.pc.setConfiguration({
      ...this.pc.getConfiguration(),
      iceServers: servers,
    });
  }
  private updateOutput() { return this.voice.muted ? Promise.resolve() : routeAudio(this.voice); }
  private onOutput = () => { void this.updateOutput().catch(error => this.cb.report(explain(error))); };
  private clearVoiceRetry() {
    window.removeEventListener("click", this.resumeVoice, true);
    window.removeEventListener("keydown", this.resumeVoice, true);
  }
  private resumeVoice = (event: Event) => {
    if (!event.isTrusted) return;
    this.clearVoiceRetry();
    void this.playVoice().catch(error => {
      if (!this.closed) this.cb.report(explain(error));
    });
  };
  async playVoice() {
    if (this.voice.srcObject) await this.voice.play();
  }
  close() {
    this.clearVoiceRetry();
    window.removeEventListener("compartscreen-output", this.onOutput);
    this.voice.pause();
    this.voice.srcObject = null;
    this.closed = true;
    clearTimeout(this.recovery);
    this.pc.onicecandidate =
      this.pc.ontrack =
      this.pc.ondatachannel =
      this.pc.oniceconnectionstatechange =
      this.pc.onnegotiationneeded =
        null;
    this.pipe?.close();
    this.pc.close();
    this.media.getTracks().forEach((t) => t.stop());
    this.pendingIce = [];
  }
}
