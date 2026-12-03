export function preference(key: string) {
  return localStorage.getItem("compartscreen-" + key) || "";
}
export function remember(key: string, value: string) {
  localStorage.setItem("compartscreen-" + key, value);
}
export function routeAudio(element: HTMLMediaElement, id = preference("output")) {
  const sink = element as HTMLMediaElement & { setSinkId?: (device: string) => Promise<void> };
  if (sink.setSinkId) return sink.setSinkId(id);
  return id ? Promise.reject(Error("Seleção de saída indisponível neste WebView2.")) : Promise.resolve();
}
export const defaultKeys = ["Ctrl+Shift+M", "Ctrl+Shift+Space", ""];
