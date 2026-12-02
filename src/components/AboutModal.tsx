import { useEffect, useState } from "react";
import AppLogo from "./AppLogo";

function AboutModal({ onClose }: { onClose: () => void }) {
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window.electronAPI === "undefined") return;
    window.electronAPI.app
      .getVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <AppLogo />
        <h3>Typer</h3>
        <p>{version ? `Versão ${version}` : "Versão indisponível"}</p>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

export default AboutModal;
