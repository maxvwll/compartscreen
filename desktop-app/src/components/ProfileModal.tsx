import { useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { Profile, explain } from "../model";
import { Modal, Avatar } from "./common";

async function avatarFrom(file: File) {
  if (
    ![
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
      "image/avif",
    ].includes(file.type) ||
    file.size > 8 * 1024 * 1024
  )
    throw Error("Escolha uma imagem de até 8 MiB.");
  const src = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const context = canvas.getContext("2d");
    if (!context) throw Error("Falha ao preparar o avatar.");
    const side = Math.min(img.width, img.height);
    context.fillStyle = "#2f3136";
    context.fillRect(0, 0, 96, 96);
    context.drawImage(
      img,
      (img.width - side) / 2,
      (img.height - side) / 2,
      side,
      side,
      0,
      0,
      96,
      96,
    );
    return canvas.toDataURL("image/jpeg", 0.78);
  } finally {
    URL.revokeObjectURL(src);
  }
}
export function ProfileModal({
  profile,
  close,
  save,
}: {
  profile: Profile;
  close: () => void;
  save: (p: Profile) => Promise<void>;
}) {
  const upload = useRef<HTMLInputElement>(null);
  const [draft, change] = useState(profile),
    [error, fail] = useState(""),
    [busy, lock] = useState(false);
  return (
    <Modal title="Meu perfil" close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          lock(true);
          try {
            await save({ ...draft, nickname: draft.nickname.trim() });
            close();
          } catch (e) {
            fail(explain(e));
          } finally {
            lock(false);
          }
        }}
      >
        <div className="profile-edit">
          <Avatar profile={draft} />
          <button type="button" disabled={busy} onClick={() => upload.current?.click()}>
            <ImagePlus size={15} />
            Trocar foto
          </button>
            <input
              ref={upload} hidden
              type="file"
              disabled={busy}
              accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                lock(true);
                try {
                  const avatar = await avatarFrom(file);
                  change((p) => ({ ...p, avatar }));
                  fail("");
                } catch (e) {
                  fail(explain(e));
                } finally {
                  lock(false);
                }
              }}
            />
        </div>
        <label>
          Apelido
          <input
            autoFocus
            required
            maxLength={32}
            value={draft.nickname}
            onChange={(e) => change({ ...draft, nickname: e.target.value })}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy || !draft.nickname.trim()}>
          Salvar perfil
        </button>
      </form>
    </Modal>
  );
}
