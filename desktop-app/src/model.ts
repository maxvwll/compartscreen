export type Profile = { nickname: string; avatar: string };
export type Member = Profile & { id: string; live: boolean; voice?: boolean };
export type Entry = {
  id: string;
  time: number;
  author: string;
  owner?: string;
  text: string;
  kind: "system" | "text" | "file";
  file?: Blob;
  name?: string;
};
export type Snapshot = {
  self: string;
  code: string;
  members: Member[];
  history: Entry[];
};
export type Preset = "light" | "fluid" | "hd" | "native";
export const presets: Record<Preset, string> = {
  light: "Leve · 540p30",
  fluid: "Fluido · 720p60",
  hd: "Alta definição · 1080p60",
  native: "Nativo · resolução original",
};
export const limit = 25 * 1024 * 1024;
export const explain = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
export function append(history: Entry[], entry: Entry) {
  const result = [...history, entry];
  let bytes = result.reduce((total, item) => total + (item.file?.size || 0), 0);
  while (result.length > 120 || bytes > 64 * 1024 * 1024)
    bytes -= result.shift()?.file?.size || 0;
  return result;
}
