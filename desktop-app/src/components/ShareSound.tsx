import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { AudioChoice, AudioSource } from "../rtc/processAudio";
import { explain } from "../model";

export function ShareSound({value, change}: {value: AudioChoice; change: (v: AudioChoice) => void}) {
  const [sources, setSources] = useState<AudioSource[]>([]);
  const [revision, refresh] = useState(0);
  const [loading,setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (value.mode !== "apps") return;
    let current = true;
    setError(""); setLoading(true); setSources([]);
    invoke<AudioSource[]>("audio_sources").then(list => {
      if (!current) return;
      setSources(list);
    }).catch(e => { if (current) setError(explain(e)); }).finally(() => { if(current) setLoading(false); });
    return () => { current = false; };
  }, [value.mode, revision]);
  return <>
    <label>Som da transmissão
      <select value={value.mode} onChange={e => change({ mode: e.target.value as AudioChoice["mode"], pids: [] })}>
        <option value="none">Somente imagem</option>
        <option value="apps">Aplicativos selecionados</option>
        <option value="exceptCall">Todo o PC, exceto CompartScreen</option>
      </select>
    </label>
    {value.mode === "apps" && <fieldset className="audio-list"><legend>Escolha até três aplicativos</legend>
      {sources.map(({pid,title}) => <label className="check" key={pid}>
        <input type="checkbox" checked={value.pids.includes(pid)} disabled={!value.pids.includes(pid) && value.pids.length === 3}
          onChange={e => change({...value, pids: e.target.checked ? [...value.pids, pid] : value.pids.filter(id => id !== pid)})} />
        {title}
      </label>)}
      {loading && <div className="skeleton" role="status" aria-label="Carregando aplicativos"><i/><i/></div>}
      {!loading && !sources.length && <small>{error || "Abra a janela do jogo e atualize a lista."}</small>}
      <button onClick={() => { change({...value, pids: []}); refresh(n => n+1); }}>Atualizar lista</button>
    </fieldset>}
    <small>{value.mode === "exceptCall" ? "Inclui os demais aplicativos, inclusive outras chamadas e notificações. Se a captura de som falhar, a imagem continua." : value.mode === "apps" ? "Selecione o jogo para enviar seu som. O vídeo será escolhido na próxima janela." : "A chamada de voz continua independente."}</small>
  </>;
}
