import { useEffect, useRef, useState } from "react";
import {
  Download,
  Trash2,
  FileText,
  Paperclip,
  PanelRightClose,
  Send,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { Entry, explain } from "../model";
import { previewable } from "../rtc/files";
import { Modal } from "./common";

function Attachment({
  entry,
  report,
}: {
  entry: Entry;
  report: (s: string) => void;
}) {
  const [url, setUrl] = useState(""),
    [open, expand] = useState(false);
  const file = entry.file!,
    name = entry.name || "anexo";
  useEffect(() => {
    if (!previewable(file.type)) return;
    const blobUrl = URL.createObjectURL(file);
    setUrl(blobUrl);
    return () => URL.revokeObjectURL(blobUrl);
  }, [file]);
  async function download() {
    try {
      await invoke(
        "save_attachment",
        new Uint8Array(await file.arrayBuffer()),
        {
          headers: {
            "x-file-name":
              name
                .normalize("NFKD")
                .replace(/[^a-zA-Z0-9 ._-]/g, "_")
                .slice(0, 120) || "anexo",
          },
        },
      );
    } catch (e) {
      report(explain(e));
    }
  }
  return (
    <div className="attachment">
      {url && (
        <button
          className="thumb"
          aria-label={"Ampliar " + name}
          onClick={() => expand(true)}
        >
          <img src={url} alt={name} loading="lazy" />
        </button>
      )}
      {!previewable(file.type) && <button onClick={download} className="download" title="Salvar arquivo">
        <FileText size={15} />
        <span>
          {name}
          <small>
            {file.size >= 1048576
              ? (file.size / 1048576).toFixed(1) + " MiB"
              : Math.ceil(file.size / 1024) + " KiB"}
          </small>
        </span>
        <Download size={15} />
      </button>}
      {open && (
        <Modal title={name} close={() => expand(false)} imageViewer>
          <img className="lightbox" src={url} alt={name} />
          <button onClick={download} className="save-image"><Download size={15}/>Salvar imagem</button>
        </Modal>
      )}
    </div>
  );
}
function Links({
  text,
  report,
}: {
  text: string;
  report: (s: string) => void;
}) {
  return (
    <>
      {text.split(/(https?:\/\/[^\s<>]+)/gi).map((part, i) =>
        /^https?:\/\//i.test(part) ? (
          <a
            key={i}
            href={part}
            onClick={(e) => {
              e.preventDefault();
              void invoke("open_link", { link: part }).catch((err) =>
                report(explain(err)),
              );
            }}
          >
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </>
  );
}
type Props = {
  self: string;
  remove: (id: string, immediate: boolean) => void;
  history: Entry[];
  sending: boolean;
  hide?: () => void;
  send: (text: string) => Promise<boolean>;
  attach: (f: File) => void;
  report: (s: string) => void;
};
const clock = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit",
  minute: "2-digit",
});
export function ChatPanel({
  self, remove, history,
  sending,
  hide,
  send,
  attach,
  report,
}: Props) {
  const [draft, setDraft] = useState(""),
    [posting, setPosting] = useState(false);
  const list = useRef<HTMLDivElement>(null),
    picker = useRef<HTMLInputElement>(null),
    follow = useRef(true);
  useEffect(() => {
    if (follow.current && list.current)
      list.current.scrollTop = list.current.scrollHeight;
  }, [history]);
  const post = async () => {
    if (!draft.trim() || posting) return;
    setPosting(true);
    try {
      if (await send(draft)) {
        setDraft((current) => (current === draft ? "" : current));
        follow.current = true;
      }
    } finally {
      setPosting(false);
    }
  };
  return (
    <aside className="chat">
      <header className="panel-head">
        <span>Mensagens</span>
        {hide && (
          <button className="icon" aria-label="Recolher chat" onClick={hide}>
            <PanelRightClose size={16} />
          </button>
        )}
      </header>
      <div
        className="log"
        role="log"
        ref={list}
        onScroll={() => {
          const el = list.current!;
          follow.current =
            el.scrollHeight - el.clientHeight - el.scrollTop < 60;
        }}
      >
        {history.map((e) => (
          <div key={e.id} className={"entry " + e.kind}>
            {e.kind === "system" ? (
              <>
                <time>{clock.format(e.time)}</time> {e.text}
              </>
            ) : (
              <>
                <header>
                  <strong>{e.author}</strong>
                  <time>{clock.format(e.time)}</time>
                  {e.owner === self && <button className="delete-message" title="Apagar para todos (Shift + clique para apagar direto)" aria-label="Apagar para todos" onClick={event => remove(e.id, event.shiftKey)}><Trash2 size={14}/></button>}
                </header>
                {e.file ? (
                  <Attachment entry={e} report={report} />
                ) : (
                  <p>
                    <Links text={e.text} report={report} />
                  </p>
                )}
              </>
            )}
          </div>
        ))}
      </div>
      <div className="composer">
        <textarea
          aria-label="Mensagem"
          placeholder="Escreva uma mensagem…"
          rows={2}
          maxLength={4000}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void post();
            }
          }}
        />
        <div>
          <input
            type="file"
            ref={picker}
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) attach(f);
            }}
          />
          <button
            className="icon"
            title="Anexar arquivo (até 25 MiB)"
            aria-label="Anexar arquivo"
            disabled={sending}
            onClick={() => picker.current?.click()}
          >
            <Paperclip size={16} />
          </button>
          <small>{sending ? "Enviando…" : "Até 25 MiB"}</small>
          <span className="spacer" />
          <button
            className="send"
            aria-label="Enviar mensagem"
            disabled={!draft.trim() || posting}
            onClick={post}
          >
            <Send size={15} />
          </button>
        </div>
      </div>
    </aside>
  );
}
