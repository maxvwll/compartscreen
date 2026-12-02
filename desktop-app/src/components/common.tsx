import { useEffect, useRef, ReactNode } from "react";
import { AudioLines, X } from "lucide-react";
import { Profile } from "../model";

export function Brand() {
  return (
    <span className="brand">
      <span className="mark">
        <AudioLines size={19} />
      </span>
      Compart<span className="brand-light">Screen</span>
    </span>
  );
}
export function Avatar({ profile }: { profile: Profile }) {
  return profile.avatar ? (
    <img className="avatar" src={profile.avatar} alt="" />
  ) : (
    <span className="avatar initials">
      {Array.from(profile.nickname)[0]?.toLocaleUpperCase() || "?"}
    </span>
  );
}
export function Modal({
  title,
  close,
  children,
  imageViewer = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  imageViewer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={e => { if (imageViewer && e.target === e.currentTarget) close(); }}
      className={imageViewer ? "modal image-viewer" : "modal"}
      aria-label={title}
    >
      <header>
        <h2>{title}</h2>
        <button className="icon" onClick={close} aria-label="Fechar">
          <X size={17} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
