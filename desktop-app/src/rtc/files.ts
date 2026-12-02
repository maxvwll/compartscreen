import { limit } from "../model";

type Incoming = {
  id: string;
  name: string;
  mime: string;
  size: number;
  bytes: number;
  parts: ArrayBuffer[];
};
export type FileReceipt = (file: Blob, name: string, id: string) => void;
const CHUNK = 16 * 1024;
const HIGH_WATER = 256 * 1024;
export const previewable = (mime: string) =>
  ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"].includes(
    mime,
  );

export class FilePipe {
  private incoming?: Incoming;
  private timer?: ReturnType<typeof setTimeout>;
  private active = false;
  private pending?: { id: string; finish: (ok: boolean) => void };
  private abort = new AbortController();
  constructor(
    private dc: RTCDataChannel,
    private receive: FileReceipt,
    private report: (text: string) => void,
  ) {
    dc.binaryType = "arraybuffer";
    dc.bufferedAmountLowThreshold = HIGH_WATER / 2;
    dc.onmessage = (event) => {
      try {
        this.read(event.data);
      } catch {
        this.report("Transferência inválida ou incompleta.");
        this.close();
      }
    };
    dc.onclose = () => this.close();
    dc.onerror = () => this.close();
  }
  get ready() {
    return this.dc.readyState === "open" && !this.active;
  }

  private read(data: unknown) {
    if (typeof data === "string") {
      if (data.length > 1024) throw Error();
      const msg = JSON.parse(data);
      if (msg.type === "ack") {
        if (this.pending?.id === msg.id) this.pending?.finish(true);
        return;
      }
      if (msg.type === "begin") {
        if (
          this.incoming ||
          !Number.isInteger(msg.size) ||
          msg.size < 0 ||
          msg.size > limit ||
          typeof msg.id !== "string" ||
          msg.id.length > 64 ||
          typeof msg.name !== "string" ||
          !msg.name ||
          msg.name.length > 255 ||
          typeof msg.mime !== "string" ||
          msg.mime.length > 100
        )
          throw Error();
        this.incoming = {
          id: msg.id,
          name: msg.name,
          mime: msg.mime,
          size: msg.size,
          bytes: 0,
          parts: [],
        };
      } else if (msg.type === "end") {
        const entry = this.incoming;
        if (!entry || msg.id !== entry.id || entry.bytes !== entry.size)
          throw Error();
        this.incoming = undefined;
        clearTimeout(this.timer);
        this.receive(
          new Blob(entry.parts, {
            type: previewable(entry.mime)
              ? entry.mime
              : "application/octet-stream",
          }),
          entry.name,
          entry.id,
        );
        this.dc.send(JSON.stringify({ type: "ack", id: entry.id }));
        return;
      } else throw Error();
    } else {
      const entry = this.incoming;
      if (
        !(data instanceof ArrayBuffer) ||
        !entry ||
        data.byteLength !== Math.min(CHUNK, entry.size - entry.bytes) ||
        !data.byteLength
      )
        throw Error();
      entry.parts.push(data);
      entry.bytes += data.byteLength;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.report("Recebimento interrompido.");
      this.close();
    }, 45000);
  }

  private drain() {
    if (this.dc.bufferedAmount <= HIGH_WATER) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const done = (ok: boolean) => {
        clearTimeout(timer);
        this.dc.removeEventListener("bufferedamountlow", low);
        this.abort.signal.removeEventListener("abort", stop);
        if (ok) resolve();
        else reject(Error("Canal interrompido."));
      };
      const low = () => done(true),
        stop = () => done(false);
      const timer = setTimeout(stop, 45000);
      this.dc.addEventListener("bufferedamountlow", low);
      this.abort.signal.addEventListener("abort", stop, { once: true });
      if (this.abort.signal.aborted) stop();
      else if (this.dc.bufferedAmount <= this.dc.bufferedAmountLowThreshold)
        low();
    });
  }

  async send(file: File, id: string) {
    if (!this.ready || file.size > limit)
      throw Error("Canal indisponível ou arquivo acima de 25 MiB.");
    this.active = true;
    try {
      this.dc.send(
        JSON.stringify({
          type: "begin",
          id,
          name: file.name.slice(0, 255) || "anexo",
          size: file.size,
          mime: file.type.slice(0, 100),
        }),
      );
      for (let offset = 0; offset < file.size; offset += CHUNK) {
        await this.drain();
        this.dc.send(await file.slice(offset, offset + CHUNK).arrayBuffer());
      }
      await this.drain();
      await new Promise<void>((resolve, reject) => {
        const finish = (ok: boolean) => {
          clearTimeout(timer);
          this.pending = undefined;
          if (ok) resolve();
          else reject(Error("Sem confirmação de recebimento."));
        };
        const timer = setTimeout(() => finish(false), 45000);
        this.pending = { id, finish };
        try {
          this.dc.send(JSON.stringify({ type: "end", id }));
        } catch {
          finish(false);
        }
      });
    } catch (error) {
      this.close();
      throw error;
    } finally {
      this.active = false;
    }
  }
  close() {
    clearTimeout(this.timer);
    this.incoming = undefined;
    this.abort.abort();
    this.pending?.finish(false);
    this.dc.onmessage = this.dc.onclose = this.dc.onerror = null;
    if (this.dc.readyState !== "closed") this.dc.close();
  }
}
