import { useEffect, useMemo, useRef, useState } from "react";
import { getKnownClassesBySource } from "../monaco/classIndex";
import {
  QUICK_OPEN_SCOPE_KEY,
  buildQuickOpenEntries,
  normalizeScope,
  readStoredScope,
  resolveScope,
  saveStoredScope,
  scopeOptions,
  type QuickOpenEntry,
  type ScopeContext,
  type ScopeRoot,
  type ScopeValue,
} from "../utils/searchScope";

interface QuickOpenClassModalProps {
  /** Roots of the active workspace (scope choices). */
  roots: ScopeRoot[];
  /** Root of the active tab / explorer, used by the "Raiz atual" scope. */
  activeContext: ScopeContext | null;
  labelOf: (connectionId: string, namespace: string) => string;
  onOpen: (entry: QuickOpenEntry) => void;
  onClose: () => void;
  /** Typing ">" first switches to the command palette; receives the text typed after it. */
  onSwitchToCommands?: (rest: string) => void;
}

const MAX_RESULTS = 100;

/** Studio's Ctrl+O is a plain substring filter (not VS Code's fuzzy/subsequence match) — this
 * mirrors that: exact-prefix matches first, then anywhere-substring matches, each group
 * alphabetical. `entries` is pre-sorted, so a full/empty query already comes back alphabetical. */
function rankMatches(query: string, entries: QuickOpenEntry[]): QuickOpenEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries.slice(0, MAX_RESULTS);
  const startsWith: QuickOpenEntry[] = [];
  const contains: QuickOpenEntry[] = [];
  for (const entry of entries) {
    const lower = entry.className.toLowerCase();
    if (lower.startsWith(q)) startsWith.push(entry);
    else if (lower.includes(q)) contains.push(entry);
  }
  return [...startsWith, ...contains].slice(0, MAX_RESULTS);
}

/** Studio's Ctrl+O "Open Class" — type a (partial) class name, arrow keys to pick, Enter to open. */
function QuickOpenClassModal({
  roots,
  activeContext,
  labelOf,
  onOpen,
  onClose,
  onSwitchToCommands,
}: QuickOpenClassModalProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [scope, setScope] = useState<ScopeValue>(() =>
    normalizeScope(readStoredScope(QUICK_OPEN_SCOPE_KEY), roots),
  );
  const inputRef = useRef<HTMLInputElement>(null);

  const options = useMemo(() => scopeOptions(roots, labelOf), [roots, labelOf]);
  const { entries, unloaded } = useMemo(() => {
    const targets = resolveScope(scope, roots, activeContext, labelOf);
    return buildQuickOpenEntries(targets, getKnownClassesBySource());
  }, [scope, roots, activeContext, labelOf]);
  const matches = useMemo(() => rankMatches(query, entries), [query, entries]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, scope]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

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
      if (target) onOpen(target);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  }

  function changeScope(value: ScopeValue) {
    setScope(value);
    saveStoredScope(QUICK_OPEN_SCOPE_KEY, value);
    inputRef.current?.focus();
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal quick-open-modal" onClick={(event) => event.stopPropagation()}>
        <div className="quick-open-bar">
          <input
            ref={inputRef}
            className="quick-open-input"
            value={query}
            onChange={(event) => {
              const value = event.target.value;
              if (onSwitchToCommands && value.startsWith(">")) onSwitchToCommands(value.slice(1));
              else setQuery(value);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Nome da classe… (digite > para comandos)"
          />
          <select
            className="scope-select"
            value={scope}
            onChange={(event) => changeScope(event.target.value as ScopeValue)}
            onKeyDown={(event) => event.key === "Escape" && onClose()}
            title="Escopo da busca de classes"
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        {unloaded.length > 0 && (
          <div className="quick-open-note">
            Raiz não carregada (expanda-a no explorador): {unloaded.join(", ")}
          </div>
        )}
        <ul className="quick-open-list">
          {matches.length === 0 && <li className="quick-open-empty">Nenhuma classe encontrada.</li>}
          {matches.map((entry, index) => (
            <li
              key={`${entry.connectionId}|${entry.namespace}|${entry.className}`}
              className={`quick-open-entry${index === selectedIndex ? " active" : ""}`}
              onMouseEnter={() => setSelectedIndex(index)}
              onClick={() => onOpen(entry)}
            >
              <span className="quick-open-name">{entry.className}</span>
              {entry.hint && <span className="quick-open-hint">{entry.hint}</span>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default QuickOpenClassModal;
