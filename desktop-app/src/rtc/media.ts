import { Preset } from "../model";

export const targetRate = (preset: Preset) =>
  ({ light: 1_500_000, fluid: 5_000_000, hd: 10_000_000, native: 16_000_000 })[preset];
export async function capture(preset: Preset) {
  if (!navigator.mediaDevices?.getDisplayMedia)
    throw Error(
      "Esta WebView não oferece captura de tela. No Windows, atualize o WebView2.",
    );
  const fps = preset === "light" ? 30 : 60;
  const dims = preset === "light" ? [960,540] : preset === "fluid" ? [1280, 720] : [1920, 1080];
  const video: MediaTrackConstraints = { frameRate: { ideal: fps } };
  if (preset !== "native")
    Object.assign(video, {
      width: { ideal: dims[0] },
      height: { ideal: dims[1] },
    });
  // The OS picker supplies video only. Sound is attached from isolated WASAPI streams.
  const stream = await navigator.mediaDevices.getDisplayMedia({ video, audio: false });
  try {
    const track = stream.getVideoTracks()[0];
    if (!track) throw Error("A fonte não forneceu vídeo.");
    track.contentHint = "detail";
    // Maximums are allowed after the system picker, not in getDisplayMedia.
    if (preset !== "native")
      await track.applyConstraints({
        width: { max: dims[0] },
        height: { max: dims[1] },
        frameRate: { max: fps },
      });
    for (const track of stream.getAudioTracks()) { stream.removeTrack(track); track.stop(); }
    return stream;
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error;
  }
}

// Edit the remote receiver capabilities before applying remote SDP. Local SDP
// passed back to the engine stays exactly as created by its offer/answer API.
export function stereo(
  description: RTCSessionDescriptionInit,
): RTCSessionDescriptionInit {
  const sections = (description.sdp || "").split(/(?=^m=)/m);
  const sdp = sections
    .map((section) => {
      if (!section.startsWith("m=audio ")) return section;
      const pt = /^a=rtpmap:(\d+) opus\/48000\/2\r?$/im.exec(section)?.[1];
      if (!pt) return section;
      const line = new RegExp("^a=fmtp:" + pt + " ([^\\r\\n]*)", "m");
      const params = new Map<string, string>();
      for (const param of (line.exec(section)?.[1] || "").split(";")) {
        const [key, value] = param.trim().split("=");
        if (key) params.set(key, value || "");
      }
      for (const [key, value] of [
        ["stereo", "1"],
        ["sprop-stereo", "1"],
        ["maxaveragebitrate", "192000"],
        ["usedtx", "0"],
      ])
        params.set(key, value);
      const fmtp =
        "a=fmtp:" +
        pt +
        " " +
        [...params].map(([k, v]) => k + "=" + v).join(";");
      return line.test(section)
        ? section.replace(line, fmtp)
        : section.replace(
            /^(a=rtpmap:[^\r\n]* opus\/48000\/2)/im,
            "$1\r\n" + fmtp,
          );
    })
    .join("");
  return { type: description.type, sdp };
}

export function preferOpus(transceiver: RTCRtpTransceiver) {
  const codecs = RTCRtpReceiver.getCapabilities?.("audio")?.codecs;
  if (codecs && transceiver.setCodecPreferences) {
    transceiver.setCodecPreferences(
      [...codecs].sort(
        (a, b) =>
          Number(b.mimeType.toLowerCase() === "audio/opus") -
          Number(a.mimeType.toLowerCase() === "audio/opus"),
      ),
    );
  }
}

export async function tune(sender: RTCRtpSender, rate: number) {
  const params = sender.getParameters();
  if (!params.encodings.length) return;
  params.encodings[0].maxBitrate = rate;
  await sender.setParameters(params);
}
