import { routeAudio } from "../devices";
import { useEffect, useRef, useState } from "react";
import {
  Expand,
  Grid2X2,
  Maximize2,
  MonitorUp,
  Volume2,
  VolumeX,
  ZoomIn,
  Play,
} from "lucide-react";
import { Member } from "../model";
import { RoomState } from "../useWebRTC";

function Player({
  member,
  stream,
  self,
  visible,
  report,
}: {
  member: Member;
  stream?: MediaStream | null;
  self: boolean;
  visible: boolean;
  report: (s: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null),
    card = useRef<HTMLElement>(null);
  const [volume, setVolume] = useState(80),
    [muted, mute] = useState(false),
    [zoom, setZoom] = useState(1),
    [blocked, block] = useState(false);
  useEffect(() => {
    const element = video.current!;
    let disposed = false;
    const updateOutput = () => { if (!self) void routeAudio(element).catch(error => report(String(error))); };
    updateOutput();
    window.addEventListener("compartscreen-output", updateOutput);
    element.srcObject = visible ? stream || null : null;
    if (stream && visible)
      element.play().then(
        () => {
          if (!disposed) block(false);
        },
        () => {
          if (!disposed) block(true);
        },
      );
    return () => {
      disposed = true;
      window.removeEventListener("compartscreen-output", updateOutput);
      element.pause();
      element.srcObject = null;
    };
  }, [stream, visible]);
  useEffect(() => {
    video.current!.volume = volume / 100;
  }, [volume, stream]);
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await card.current!.requestFullscreen();
    } catch {
      report("Tela cheia indisponível nesta WebView. Use o modo teatro.");
    }
  }
  return (
    <article className="player" hidden={!visible} ref={card}>
      <header>
        <i className="live-dot" />
        <strong>
          {member.nickname}
          {self && " (você)"}
        </strong>
      </header>
      <div className="viewport">
        <div
          className="zoom-surface"
          style={{ transform: zoom === 1 ? undefined : `scale(${zoom})` }}
        >
          <video
            ref={video}
            playsInline
            muted={self || muted}
            aria-label={"Tela de " + member.nickname}
          />
        </div>
        {!stream && <span className="video-info">Aguardando mídia…</span>}
        {blocked && (
          <button
            className="play"
            onClick={() =>
              video.current?.play().then(
                () => block(false),
                () => report("Falha ao reproduzir a mídia."),
              )
            }
          >
            <Play size={14} />
            Reproduzir
          </button>
        )}
      </div>
      <footer>
        {self ? (
          <small>Prévia local · sem retorno de áudio</small>
        ) : (
          <>
            <button
              className="icon"
              onClick={() => mute(!muted)}
              aria-label={muted ? "Ativar áudio" : "Silenciar"}
            >
              {muted || !volume ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <input
              type="range"
              aria-label={"Volume de " + member.nickname}
              min="0"
              max="100"
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
            />
            <small>{volume}%</small>
          </>
        )}
        <span className="spacer" />
        <label className="zoom">
          <ZoomIn size={14} /> Zoom
          <select
            aria-label="Zoom"
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
          >
            {[1, 1.25, 1.5, 2].map((v) => (
              <option key={v} value={v}>
                {v === 1 ? "Ajustar" : `${v * 100}%`}
              </option>
            ))}
          </select>
        </label>
        <button className="icon" aria-label="Tela cheia" onClick={fullscreen}>
          <Expand size={15} />
        </button>
      </footer>
    </article>
  );
}
type Props = {
  state: RoomState;
  focus: string | null;
  reset: () => void;
  theater: boolean;
  toggle: () => void;
  start: () => void;
  report: (s: string) => void;
};
export function VideoStage({
  state,
  focus,
  reset,
  theater,
  toggle,
  start,
  report,
}: Props) {
  const live = state.members.filter((m) =>
    m.id === state.self ? !!state.local : m.live,
  );
  const activeFocus = live.some((m) => m.id === focus) ? focus : null;
  return (
    <section className="stage">
      <header className="panel-head">
        <span>
          Transmissões <b className="count">{live.length}</b>
        </span>
        <div>
          {activeFocus && (
            <button
              onClick={reset}
              className="icon"
              title="Ver todas"
              aria-label="Ver todas"
            >
              <Grid2X2 size={16} />
            </button>
          )}
          <button
            className="icon"
            aria-label={theater ? "Sair do modo teatro" : "Modo teatro"}
            title="Modo teatro"
            aria-pressed={theater}
            onClick={toggle}
          >
            <Maximize2 size={16} />
          </button>
        </div>
      </header>
      {!live.length ? (
        <div className="empty-stage">
          <span className="screen-glyph">
            <MonitorUp size={38} strokeWidth={1.4} />
          </span>
          <h2>Nenhuma transmissão</h2>
          <button onClick={start} disabled={state.picking}>
            <MonitorUp size={15} />
            {state.picking ? "Escolhendo fonte…" : "Compartilhar tela"}
          </button>
        </div>
      ) : (
        <div
          className={
            "players " + (live.length > 1 && !activeFocus ? "many" : "")
          }
        >
          {live.map((m) => (
            <Player
              key={m.id}
              member={m}
              stream={m.id === state.self ? state.local : state.streams[m.id]}
              self={m.id === state.self}
              visible={!activeFocus || activeFocus === m.id}
              report={report}
            />
          ))}
        </div>
      )}
    </section>
  );
}
