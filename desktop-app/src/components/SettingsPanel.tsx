import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import type { RoomSession, RoomState } from "../useWebRTC";
import { defaultKeys, preference, remember, routeAudio } from "../devices";
import { explain } from "../model";

export function SettingsPanel({session, state, version, theme, setTheme, snow, setSnow}: {
  session: RoomSession; state: RoomState; version: string;
  theme: string; setTheme: (v:string)=>void; snow:boolean; setSnow:(v:boolean)=>void;
}) {
  const [devices,setDevices] = useState<MediaDeviceInfo[]>([]);
  const [input,setInput] = useState(() => preference("input"));
  const [output,setOutput] = useState(() => preference("output"));
  const [error,setError] = useState("");
  const [testing,setTesting] = useState(false);
  const [level,setLevel] = useState(0);
  const [testNoise,setTestNoise] = useState(state.noise);
  const [keys,setKeys] = useState(() => defaultKeys.map((v,i)=>localStorage.getItem("compartscreen-hotkey-"+i) ?? v));
  const [editing,setEditing] = useState<number|null>(null);
  const [page,setPage] = useState("audio");
  const active = useRef<AbortController>();
  const monitor = useRef<HTMLAudioElement>(null);
  const supported = !!navigator.mediaDevices?.getSupportedConstraints().noiseSuppression;

  useEffect(() => {
    let alive = true;
    const refresh = () => navigator.mediaDevices?.enumerateDevices()
      .then(list => { if (alive) setDevices(list); }).catch(() => {});
    void refresh();
    navigator.mediaDevices?.addEventListener("devicechange",refresh);
    return () => {
      alive = false;
      navigator.mediaDevices?.removeEventListener("devicechange",refresh);
      active.current?.abort();
    };
  },[]);

  async function testMic() {
    if (active.current) { active.current.abort(); return; }
    const controller = new AbortController();
    active.current = controller;
    setError(""); setTesting(true);
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const player = monitor.current!;
    function clear() {
      clearInterval(timer); clearTimeout(deadline);
      player.pause(); player.srcObject = null;
      stream?.getTracks().forEach(track => track.stop());
      if (context) void context.close().catch(() => {});
    }
    controller.signal.addEventListener("abort", () => {
      clear(); active.current = undefined;
      setLevel(0); setTesting(false);
    }, {once:true});
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:{
        deviceId: input ? {exact:input} : undefined,
        echoCancellation:true, autoGainControl:true, noiseSuppression:testNoise,
      }});
      if (controller.signal.aborted) { stream.getTracks().forEach(track=>track.stop()); return; }
      const ctx = context = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      const source = ctx.createMediaStreamSource(stream);
      const destination = ctx.createMediaStreamDestination();
      source.connect(analyser); analyser.connect(destination);
      await ctx.resume();
      if (controller.signal.aborted) return;
      await routeAudio(player,output);
      if (controller.signal.aborted) return;
      player.srcObject = destination.stream;
      player.volume = 0.35;
      await player.play();
      if (controller.signal.aborted) return;
      const samples = new Float32Array(analyser.fftSize);
      timer = setInterval(()=>{
        analyser.getFloatTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((sum,value)=>sum+value*value,0) / samples.length);
        setLevel(Math.min(100,Math.round(rms * 400)));
      },120);
      deadline = setTimeout(() => controller.abort(), 30000);
      setDevices(await navigator.mediaDevices.enumerateDevices());
    } catch (e) {
      if (!controller.signal.aborted) { setError(explain(e)); controller.abort(); }
    }
  }

  async function setKey(action:number, shortcut:string) {
    try {
      await invoke("set_hotkey",{action,shortcut});
      session.resetHeld();
      session.setHotkeyIssue(action,false);
      setKeys(current=>current.map((key,i)=>i===action?shortcut:key));
      remember("hotkey-"+action,shortcut);
      setEditing(null);
    } catch { setError("Combinação indisponível. Tente outra ou limpe o atalho."); }
  }
  function changePage(value:string) {
    active.current?.abort(); setError(""); setEditing(null); setPage(value);
  }
  const selectDevices = (kind:MediaDeviceKind) =>
    devices.filter(d=>d.kind===kind && d.deviceId && d.deviceId !== "default")
      .map((d,i)=><option value={d.deviceId} key={d.deviceId}>{d.label || "Dispositivo " + (i+1)}</option>);
  const option = (id:string,kind:MediaDeviceKind) => id && !devices.some(d=>d.kind===kind&&d.deviceId===id)
    ? <option value={id}>Dispositivo salvo indisponível</option> : null;

  return <>
    <div className="settings-tabs">
      {["Áudio","Atalhos","Aparência"].map((name,i)=><button key={name} aria-pressed={page===["audio","keys","theme"][i]} onClick={()=>changePage(["audio","keys","theme"][i])}>{name}</button>)}
    </div>
    {error && <small role="alert">{error}</small>}
    {page==="audio" && <>
      <label>Entrada do microfone
        <select value={input} disabled={testing} onChange={e=>{
          const id=e.target.value;
          void session.setInput(id).then(()=>{setInput(id);setError("");}).catch(e=>setError(explain(e)));
        }}><option value="">Padrão do Windows</option>{option(input,"audioinput")}{selectDevices("audioinput")}</select>
      </label>
      <label>Saída de som
        <select value={output} disabled={testing} onChange={e=>{
          const id=e.target.value;
          void routeAudio(monitor.current!,id).then(()=>{
            setOutput(id);remember("output",id);window.dispatchEvent(new Event("compartscreen-output"));setError("");
          }).catch(e=>setError(explain(e)));
        }}><option value="">Padrão do Windows</option>{option(output,"audiooutput")}{selectDevices("audiooutput")}</select>
      </label>
      <label className="check"><input type="checkbox" checked={state.noise} disabled={!supported||testing} onChange={e=>void session.setNoise(e.target.checked).catch(e=>setError(explain(e)))}/> Suprimir ruído do microfone</label>
      <small>{!supported ? "Supressão indisponível no WebView2." : state.mic ? state.noiseApplied===null ? "Estado da supressão não informado pelo WebView2." : state.noiseApplied ? "Supressão ativa na chamada." : "Supressão desligada na chamada." : "Preferência aplicada ao ligar o microfone."}</small>
      <fieldset className="audio-list">
        <legend>Teste local do microfone</legend>
        <label className="check"><input type="checkbox" disabled={testing||!supported} checked={testNoise} onChange={e=>setTestNoise(e.target.checked)}/> Usar supressão no teste</label>
        <small>Use fones. O retorno local dura até 30 segundos. Se os dispositivos estiverem sem nome, faça um teste para liberar a lista.</small>
        <div className="settings-tabs"><button onClick={()=>void testMic()}>{testing ? "Parar teste" : "Testar microfone"}</button><meter aria-label="Nível do microfone" min={0} max={100} value={level}/></div>
      </fieldset>
      <audio ref={monitor}/>
    </>}
    {page==="keys" && <>
      <label className="check"><input type="checkbox" checked={state.ptt} onChange={e=>void session.setPtt(e.target.checked).catch(e=>setError(explain(e)))}/>Pressionar para falar</label>
      <small>Clique em um atalho e pressione a nova combinação. Esc cancela.</small>
      {["Mutar microfone","Pressionar para falar","Parar transmissão"].map((name,index)=>
        <div className="key-row" key={name}>
          <span>{name}{state.hotkeyIssues[index] && <small className="key-warning">Em uso por outro app. Escolha outro atalho.</small>}</span>
          <button onClick={()=>{setError("");setEditing(index);}} onBlur={()=>setEditing(null)} onKeyDown={e=>{
            if (editing!==index) return;
            e.preventDefault();e.stopPropagation();
            if (e.key==="Escape") {setEditing(null);return;}
            if (["Control","Shift","Alt","Meta"].includes(e.key)) return;
            const key = e.code==="Space" ? "Space" : /^Key[A-Z]$/.test(e.code) ? e.code.slice(3)
              : /^Digit[0-9]$/.test(e.code) ? e.code.slice(5) : /^F\d+$/.test(e.code) ? e.code : "";
            if (!key) {setError("Escolha uma letra, número, Espaço ou tecla F.");return;}
            const modifiers = [e.ctrlKey&&"Ctrl",e.shiftKey&&"Shift",e.altKey&&"Alt",e.metaKey&&"Super"].filter(Boolean);
            if (!modifiers.length && !/^F\d+$/.test(key)) {setError("Combine com Ctrl, Alt, Shift ou Windows.");return;}
            if (!e.repeat) void setKey(index,[...modifiers,key].join("+"));
          }}>{editing===index ? "Pressione as teclas" : keys[index] || "Definir"}</button>
          <button onClick={()=>void setKey(index,"")} disabled={!keys[index]} aria-label={"Limpar " + name}>Limpar</button>
        </div>)}
      <small>Shift + clique na lixeira apaga sem confirmação.</small>
    </>}
    {page==="theme" && <>
      <label>Tema do aplicativo<select value={theme} onChange={e=>setTheme(e.target.value)}>
        <option value="mint">Verde suave</option><option value="slate">Cinza azulado</option><option value="lilac">Lilás</option><option value="winter">Natal · pinho e cranberry</option>
      </select></label>
      <label className="check"><input type="checkbox" checked={snow} onChange={e=>setSnow(e.target.checked)}/> Efeitos na tela inicial (neve e trenó no Natal)</label>
    </>}
    {version && <small>CompartScreen {version}</small>}
  </>;
}
