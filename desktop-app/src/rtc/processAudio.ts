import { explain } from "../model";
import { invoke } from "@tauri-apps/api/core";
export type AudioChoice = { mode: "none" | "exceptCall" | "apps"; pids: number[] };
export type AudioSource = { pid: number; title: string };

export async function attachSound(stream: MediaStream, choice: AudioChoice, report: (s: string) => void) {
  if (choice.mode === "none") return () => {};
  const targets = choice.mode === "apps" ? choice.pids : [null];
  if (!targets.length) throw Error("Selecione um aplicativo para transmitir o som.");
  const ctx = new AudioContext({sampleRate: 48000, latencyHint: "interactive"});
  const destination = ctx.createMediaStreamDestination();
  const track = destination.stream.getAudioTracks()[0];
  const keys = new Set<string>();
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    for (const key of keys) void invoke("close_audio", { key }).catch(() => {});
    keys.clear();
    track.stop();
    void ctx.close().catch(() => {});
  };
  try {
    await ctx.resume();
    await ctx.audioWorklet.addModule("/pcm-player.js");
    for (const pid of targets) {
      const key = crypto.randomUUID();
      const node = new AudioWorkletNode(ctx, "process-audio", {numberOfInputs: 0, outputChannelCount: [2]});
      node.connect(destination);
      await invoke("open_audio", {key, pid});
      if (stopped) { await invoke("close_audio",{key}); throw Error("Captura interrompida."); }
      keys.add(key);
      // Pulling keeps at most one IPC read in flight per source.
      void (async () => {
        while (!stopped) {
          const data = await invoke<ArrayBuffer>("read_audio", {key});
          if (!stopped && data.byteLength) {
            node.port.postMessage(data, [data]);
          }
        }
      })().catch(error => {
        if (stopped) return;
        stop();
        report("Transmitindo somente a imagem. " + explain(error));
      });
      if (stopped) throw Error("Captura interrompida.");
    }
    track.contentHint = "music";
    stream.addTrack(track);
    return stop;
  } catch (e) { stop(); throw e; }
}
