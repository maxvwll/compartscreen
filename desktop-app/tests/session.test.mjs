import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { createServer } from "vite";

test(
  process.env.COMPART_GROUP_SIZE ? "grupo em malha com voz e tela" : "três aplicativos sem conta, convite, voz, tela, chat e arquivo",
  { timeout: process.env.COMPART_GROUP_SIZE ? 240000 : 115000 },
  async (t) => {
    const ui = await createServer({
      server: { host: "127.0.0.1", port: 0 },
      logLevel: "error",
    });
    await ui.listen();
    t.after(() => ui.close());
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || undefined,
      args: [
        "--autoplay-policy=no-user-gesture-required",
        "--allow-loopback-in-peer-connection",
        "--disable-dev-shm-usage",
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
      ],
    });
    t.after(() => browser.close());
    const processes = new Set();
    t.after(() => {
      for (const child of processes) child.kill();
    });
    const errors = [];
    async function client(nick) {
      const page = await browser.newPage({
        viewport: { width: 1152, height: 720 },
      });
      page.setDefaultTimeout(12000);
      page.on("pageerror", (e) => errors.push(e.message));
      let child;
      await page.exposeFunction("native", async (cmd, args) => {
        if (cmd === "settings") return { ptt: false };
        if (cmd === "open_session") {
          let first = true;
          const binary =
            process.env.BRIDGE_BIN ||
            resolve(
              "../direct/target/debug/examples/test_bridge" +
                (process.platform === "win32" ? ".exe" : ""),
            );
          child = spawn(binary, [], { stdio: ["pipe", "pipe", "pipe"] });
          processes.add(child);
          const proc = child;
          let err = "";
          proc.stderr.on("data", (d) => (err += d.toString()));
          return await new Promise((ok, fail) => {
            const rl = createInterface({ input: proc.stdout });
            let chain = Promise.resolve();
            rl.on("line", (line) => {
              chain = chain
                .then(async () => {
                  const v = JSON.parse(line);
                  await page.evaluate((v) => window.pushEvent(v), v);
                  if (first) {
                    first = false;
                    ok();
                  }
                })
                .catch(fail);
            });
            proc.once("error", fail);
            proc.once("exit", () => {
              processes.delete(proc);
              if (first) fail(Error(err));
              else if (child === proc && !page.isClosed())
                void page
                  .evaluate(() => window.pushEvent({ op: "down" }))
                  .catch(() => {});
            });
            proc.stdin.write(JSON.stringify(args) + "\n");
          });
        }
        if (cmd === "close_session") {
          let old = child;
          child = null;
          old?.kill();
          return;
        }
        if (cmd === "send_event") {
          child.stdin.write(JSON.stringify(args.data) + "\n");
          return;
        }
      });
      await page.addInitScript(() => {
        let i = 0;
        window.__TAURI_INTERNALS__ = {
          metadata: {currentWindow:{label:"main"}},
          transformCallback: () => ++i,
          unregisterCallback: () => {},
          invoke: async (cmd, args) => {
            if (cmd === "plugin:event|listen") return ++i;
            if (cmd === "plugin:window|is_minimized") return window.minimized;
            if (cmd === "plugin:window|unminimize") {window.minimized=false;return;}
            if (cmd === "set_hotkey") {
              if (window.simulateBusy && args.action === 0 && args.shortcut === "Ctrl+Shift+M") throw Error("HotKey already registered");
              window.devHotkeys ??= {};
              window.devHotkeys[args.action] = args.shortcut;
              return;
            }
            if (cmd === "open_session") {
              window.pushEvent = (v) => {
                if(v.op==="joined" && v.invites?.length){
                  v.invites=[v.invites[0].replace("127.0.0.1","192.0.2.8"),v.invites[0]];
                  v.networks={"192.0.2.8":"Wi-Fi","127.0.0.1":"Radmin VPN"};
                }
                args.events.onmessage(v);
              };
              return window.native(cmd, {
                profile: args.profile,
                invite: args.invite,
              });
            }
            if (cmd === "audio_sources") return [{pid: 42, title: "Jogo de teste"}];
            if (cmd === "open_audio") {
              if (window.failAudio || window.failApp && args.pid === 42 || window.failExclusionStart && args.pid === null)
                throw Error("Fonte indisponível");
              if (args.pid !== 42 && args.pid !== null) throw Error("PID incorreto");
              window.audioPid = args.pid;
              window.activeAudio = args.key;
              return;
            }
            if (cmd === "close_audio") { window.activeAudio = null; return; }
            if (cmd === "read_audio") {
              await new Promise(resolve => setTimeout(resolve,20));
              if (window.failExclusionRead && window.audioPid === null)
                throw Error("O áudio isolado foi interrompido.");
              const block = new Int16Array(1920);
              for (let i=0;i<960;i++) block[2*i]=block[2*i+1]=8192*Math.sin(2*Math.PI*i/48);
              return block.buffer;
            }
            return window.native(cmd, args || {});
          },
        };
        const Original = RTCPeerConnection;
        window.pcs = [];
        window.RTCPeerConnection = class extends Original {
          constructor(config) {
            super(config);
            window.pcs.push(this);
          }
        };
        const originalMic = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async options => {
          const result = await originalMic(options);
          window.mic = result.getAudioTracks()[0];
          return result;
        };
        navigator.mediaDevices.getDisplayMedia = async options => {
          if (options.audio !== false) throw Error("Captura do mix global solicitada.");
          const c = document.createElement("canvas");
          c.width = 640;
          c.height = 360;
          const ctx = c.getContext("2d");
          setInterval(() => {
            ctx.fillStyle = "#277460";
            ctx.fillRect(0, 0, 640, 360);
            ctx.fillStyle = "white";
            ctx.fillText(String(performance.now()), 15, 50);
          }, 60);
          return c.captureStream(15);
        };
      });

      await page.goto("http://127.0.0.1:" + ui.httpServer.address().port);
      await page.getByLabel("Seu apelido").fill(nick);
      return page;
    }
    if (process.env.COMPART_GROUP_SIZE) {
      const size = Number(process.env.COMPART_GROUP_SIZE);
      assert.ok(Number.isInteger(size) && size >= 2 && size <= 16);
      const host = await client("Anfitrião");
      await host.getByRole("button", {name: "Criar conversa"}).click();
      await host.getByLabel("Endereço do anfitrião").selectOption({label:"Radmin VPN · 127.0.0.1"});
      const invite = await host.getByLabel("Convite da conversa").inputValue();
      await host.getByRole("button", {name:"Fechar",exact:true}).click();
      const group = [host];
      for (let n = 1; n < size; n++) {
        const guest = await client("Jogador " + n);
        await guest.getByRole("button",{name:"Tenho um convite"}).click();
        await guest.getByLabel("Convite ou IP do amigo").fill(invite);
        await guest.getByRole("button",{name:"Conectar",exact:true}).click();
        await guest.getByRole("button",{name:"Sair da conversa"}).waitFor();
        group.push(guest);
      }
      await host.getByRole("button",{name:"Ligar",exact:true}).click();
      for (const guest of group.slice(1)) await guest.getByRole("button",{name:"Atender"}).click();
      await Promise.all(group.map(page => page.waitForFunction(async total => {
        if (window.pcs.length !== total) return false;
        const inbound = await Promise.all(window.pcs.map(async pc => {
          if (pc.connectionState !== "connected") return false;
          const rx = pc.getTransceivers()[2]?.receiver;
          return rx && [...(await rx.getStats()).values()].some(r => r.type === "inbound-rtp" && r.packetsReceived > 0);
        }));
        return inbound.every(Boolean);
      }, size-1, {timeout:75000, polling:500})));
      await host.getByRole("button",{name:"Transmitir tela"}).click();
      await host.getByRole("button",{name:"Escolher tela ou janela"}).click();
      await Promise.all(group.slice(1).map(page => page.waitForFunction(
        () => (document.querySelector("video")?.videoWidth || 0) > 0, null, {timeout:45000}
      )));
      await host.getByRole("button",{name:"Parar tela"}).click();
      await host.getByRole("button",{name:"Sair da conversa"}).click();
      await Promise.all(group.slice(1).map(p=>p.getByRole("button",{name:"Criar conversa"}).waitFor()));
      assert.deepEqual(errors,[]);
      t.diagnostic(size+" clientes, "+(size*(size-1)/2)+" pares com voz, "+(size-1)+" espectadores receberam vídeo.");
      return;
    }
    const a = await client("Lia"),
      b = await client("Rui"),
      c = await client("Ana");
    assert.equal(await a.getByRole("button",{name:/bot/i}).count(),0);
    await a.getByRole("button", { name: "Configurações" }).click();
    await a.getByRole("button",{name:"Aparência"}).click();
    await a.getByLabel("Tema do aplicativo").selectOption("winter");
    await a.getByLabel(/Efeitos na tela inicial/).check();
    await a.locator(".sleigh-lane img").waitFor();
    await a.waitForFunction(()=>document.querySelector(".sleigh-lane img")?.naturalWidth > 0);
    await a.emulateMedia({reducedMotion:"reduce"});
    assert.equal(await a.locator(".sleigh-lane").isVisible(),false);
    await a.getByLabel(/Efeitos na tela inicial/).uncheck();
    await a.getByLabel("Tema do aplicativo").selectOption("mint");
    await a.getByRole("button",{name:"Áudio",exact:true}).click();
    await a.getByText(/Preferência aplicada ao ligar o microfone/).waitFor();
    await a.getByRole("button", { name: "Fechar", exact: true }).click();
    if (process.env.CAPTURE_DOCS)
      await a.screenshot({ path: "../docs/inicio.png" });
    await a.getByRole("button", { name: "Criar conversa" }).click();
    // Simulate Windows listing two adapters. Dial the real loopback listener.
    await a.getByLabel("Endereço do anfitrião").selectOption({label:"Radmin VPN · 127.0.0.1"});
    const invite = await a.getByLabel("Convite da conversa").inputValue();
    await a.getByRole("button", { name: "Fechar", exact: true }).click();
    await b.evaluate(() => {
      const original = HTMLAudioElement.prototype.play;
      HTMLAudioElement.prototype.play = function () {
        if (!window.blockedVoice && this.srcObject) {
          window.blockedVoice = this;
          return Promise.reject(new DOMException("Gesture required", "NotAllowedError"));
        }
        return original.call(this);
      };
    });
    for (const p of [b, c]) {
      await p.getByRole("button", { name: "Tenho um convite" }).click();
      await p.getByLabel("Convite ou IP do amigo").fill(invite);
      await p.getByRole("button", { name: "Conectar", exact: true }).click();
      await p.getByRole("button", { name: "Sair da conversa" }).waitFor();
    }
    await b.getByText("Clique na janela ou pressione uma tecla para ouvir a chamada.").waitFor();
    await b.keyboard.press("Shift");
    await b.waitForFunction(() => window.blockedVoice && !window.blockedVoice.paused);
    await a.getByRole("button", { name: "Ligar", exact: true }).click();
    await b.getByRole("button", { name: "Atender" }).click();
    await a.waitForFunction(() =>
      window.pcs.some((pc) =>
        pc.getSenders().some((s) => s.track === window.mic),
      ),
    );
    assert.equal(await c.evaluate(() => !!window.mic), false);
    await a.getByLabel("Configurações").click();
    await a.getByLabel("Suprimir ruído do microfone").click();
    await a.getByText("Supressão desligada na chamada.").waitFor();
    await a.waitForFunction(() => window.mic.getSettings().noiseSuppression === false);
    await a.getByLabel("Suprimir ruído do microfone").click();
    await a.getByText("Supressão ativa na chamada.").waitFor();
    await a.waitForFunction(() => window.mic.getSettings().noiseSuppression === true);
    await a.getByRole("button", {name: "Fechar",exact:true}).click();
    await a
      .getByLabel("Mensagem", { exact: true })
      .fill("Todo mundo pronto para a partida?");
    await a.getByLabel("Enviar mensagem").click();
    await c.getByText("Todo mundo pronto para a partida?").waitFor();
    if (process.env.CAPTURE_DOCS)
      await a.screenshot({ path: "../docs/conversa.png" });
    assert.equal(await b.getByLabel("Apagar para todos").count(),0);
    await a.getByLabel("Apagar para todos").click({modifiers:["Shift"]});
    await c.getByText("Todo mundo pronto para a partida?").waitFor({state:"detached"});
    await a.getByRole("button", { name: "Transmitir tela" }).click();
    assert.equal(await a.getByLabel("Som da transmissão").inputValue(),"none");
    await a.getByLabel("Som da transmissão").selectOption("apps");
    assert.equal(await a.getByText("Escolher tela ou janela").isDisabled(),true);
    await a.getByLabel("Jogo de teste").check();
    assert.equal(await a.getByLabel("Qualidade").inputValue(),"light");
    await a.getByRole("button", { name: "Escolher tela ou janela" }).click();
    await b.waitForFunction(
      () => document.querySelector("video")?.videoWidth > 0,
      null,
      { timeout: 30000 },
    );
    await b.waitForFunction(async () => {
      for (const pc of window.pcs) {
        const rx = pc.getTransceivers()[1]?.receiver;
        if (rx && [...(await rx.getStats()).values()].some(s => s.type === "inbound-rtp" && s.totalAudioEnergy > 0)) return true;
      }
      return false;
    });
    await a.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width=3000; canvas.height=740;
      const blob = await new Promise(resolve=>canvas.toBlob(resolve));
      const items = new DataTransfer();
      items.items.add(new File([blob],"survival.png",{type:"image/png"}));
      window.dispatchEvent(new ClipboardEvent("paste",{clipboardData:items}));
    });
    await a.getByRole("button",{name:"Enviar anexo"}).click();
    const image = b.getByRole("button",{name:"Ampliar survival.png"});
    await image.waitFor();
    assert.equal(await image.count(),1);
    assert.equal(await b.locator(".entry.file .download").count(),0);
    await b.setViewportSize({width:740,height:520});
    await image.click();
    const viewer = b.getByRole("dialog",{name:"survival.png"});
    const bounds = await viewer.locator(".lightbox").boundingBox();
    assert.ok(bounds.width > 320 && bounds.x >=0 && bounds.x + bounds.width <= 741);
    assert.ok(bounds.height <= 520 && bounds.y >=0 && bounds.y + bounds.height <= 521);
    await viewer.locator(".lightbox").click();
    assert.equal(await viewer.isVisible(),true);
    await b.mouse.click(5,200);
    await viewer.waitFor({state:"detached"});
    await image.click(); await b.keyboard.press("Escape");
    await viewer.waitFor({state:"detached"});
    await a.getByLabel("Apagar para todos").click({modifiers:["Shift"]});
    await image.waitFor({state:"detached"});
    await c.getByLabel("Ampliar survival.png").waitFor({state:"detached"});
    await a.locator("input[type=file]").setInputFiles({
      name: "teste.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("compartscreen"),
    });
    await a.getByRole("button",{name:"Enviar anexo"}).click();
    await b.getByRole("button", { name: /teste.txt/ }).waitFor();
    await a.getByRole("button", { name: "Parar tela" }).click();
    await a.waitForFunction(() => window.activeAudio === null);
    await a.evaluate(() => {window.failExclusionStart = true;});
    await a.getByRole("button",{name:"Transmitir tela"}).click();
    await a.getByLabel("Som da transmissão").selectOption("exceptCall");
    await a.getByRole("button",{name:"Escolher tela ou janela"}).click();
    await a.getByText(/Transmitindo somente a imagem/).waitFor();
    await a.getByText("CompartScreen está transmitindo sua tela").waitFor();
    await a.getByRole("button",{name:"Parar tela"}).click();
    await a.getByText("CompartScreen está transmitindo sua tela").waitFor({state:"detached"});
    await a.evaluate(() => { window.failExclusionStart = false; });
    await a.getByRole("button",{name:"Transmitir tela"}).click();
    await a.getByLabel("Som da transmissão").selectOption("exceptCall");
    await a.getByRole("button",{name:"Escolher tela ou janela"}).click();
    await a.getByText("CompartScreen está transmitindo sua tela").waitFor();
    await a.evaluate(() => { window.failExclusionRead = true; });
    await a.getByText(/Transmitindo somente a imagem.*áudio isolado foi interrompido/).waitFor();
    await b.waitForFunction(() => (document.querySelector("video")?.videoWidth || 0) > 0);
    await a.waitForFunction(() => window.activeAudio === null && window.mic.readyState === "live");
    await a.getByRole("button",{name:"Parar tela"}).click();
    await b.getByRole("button", { name: "Sair da conversa" }).click();
    await b.getByRole("button", { name: "Criar conversa" }).waitFor();
    await a.getByRole("button", { name: "Sair da conversa" }).click();
    await c.getByRole("button", { name: "Criar conversa" }).waitFor();
    assert.deepEqual(errors, []);
  },
);
