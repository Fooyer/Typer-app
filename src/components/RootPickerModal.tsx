import { useEffect, useMemo, useRef, useState } from "react";
import { fuzzyFilter } from "../utils/fuzzy";
import type { ScopeRoot } from "../utils/searchScope";

interface RootPickerModalProps {
  roots: ScopeRoot[];
  labelOf: (connectionId: string, namespace: string) => string;
  /** What the chosen root will be used for, shown in the placeholder. */
  purpose?: string;
  onPick: (root: ScopeRoot) => void;
  onCancel: () => void;
}

/** Quick picker that asks which workspace root an action (SQL, Agent) should use. */
function RootPickerModal({ roots, labelOf, purpose, onPick, onCancel }: RootPickerModalProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<Element | null>(null);

  const entries = useMemo(
    () => roots.map((root) => ({ root, label: labelOf(root.connectionId, root.namespace) })),
    [roots, labelOf],
  );
  const matches = useMemo(
    () => (query.trim() ? fuzzyFilter(entries, query.trim(), (e) => e.label).map((m) => m.item) : entries),
    [entries, query],
  );

  useEffect(() => {
    previousFocus.current = document.activeElement;
    inputRef.current?.focus();
    // Return focus to where it was (the editor) when the picker goes away.
    return () => {
      if (previousFocus.current instanceof HTMLElement) previousFocus.current.focus();
    };
  }, []);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((index) => Math.min(index + 1, matches.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = matches[selectedIndex];
      if (target) onPick(target.root);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    }
  }

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal quick-open-modal" onClick={(event) => event.stopPropagation()}>
        <div className="quick-open-bar">
          <input
            ref={inputRef}
            className="quick-open-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`Escolha a raiz${purpose ? ` para ${purpose}` : ""}…`}
          />
        </div>
        <ul className="quick-open-list">
          {matches.length === 0 && <li className="quick-open-empty">Nenhuma raiz encontrada.</li>}
          {matches.map((entry, index) => (
            <li
              key={entry.root.id}
              className={`quick-open-entry${index === selectedIndex ? " active" : ""}`}
              onMouseEnter={() => setSelectedIndex(index)}
              onClick={() => onPick(entry.root)}
            >
              <span className="quick-open-name">{entry.label}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default RootPickerModal;
