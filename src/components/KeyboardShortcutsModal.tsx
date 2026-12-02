import { useEffect } from "react";
import { groupShortcuts } from "../commands/shortcuts";
import type { Command } from "../commands/registry";

interface KeyboardShortcutsModalProps {
  commands: Command[];
  onClose: () => void;
}

function KeyboardShortcutsModal({ commands, onClose }: KeyboardShortcutsModalProps) {
  const groups = groupShortcuts(commands);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxHeight: "80vh", overflow: "auto" }}>
        <h3>Atalhos de Teclado</h3>
        {groups.map((group) => (
          <section key={group.category}>
            <h4>{group.category}</h4>
            <ul className="quick-open-list">
              {group.items.map((item) => (
                <li key={item.id}>
                  <span className="palette-title">{item.title}</span>
                  <kbd className="palette-shortcut">{item.shortcut}</kbd>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

export default KeyboardShortcutsModal;
