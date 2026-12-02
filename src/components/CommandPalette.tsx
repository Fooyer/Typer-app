import { useEffect, useRef, useState } from "react";
import { paletteText, rankPaletteItems } from "../commands/palette";
import type { Command } from "../commands/registry";
import { loadRecent, pushRecent, saveRecent } from "../utils/recentCommands";

interface CommandPaletteProps {
  commands: Command[];
  onClose: () => void;
  initialQuery?: string;
}

function Highlighted({ text, matches }: { text: string; matches: number[] }) {
  if (matches.length === 0) return <>{text}</>;
  const set = new Set(matches);
  const parts: React.ReactNode[] = [];
  let i = 0;
  while (i < text.length) {
    const hit = set.has(i);
    let j = i;
    while (j < text.length && set.has(j) === hit) j++;
    const slice = text.slice(i, j);
    parts.push(hit ? <mark key={i}>{slice}</mark> : <span key={i}>{slice}</span>);
    i = j;
  }
  return <>{parts}</>;
}

function CommandPalette({ commands, onClose, initialQuery = "" }: CommandPaletteProps) {
  const [query, setQuery] = useState(initialQuery);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const previousFocus = useRef<Element | null>(document.activeElement);
  // Snapshot at open: `commands` is rebuilt on every App render, recents only change on run.
  const [recent] = useState(loadRecent);

  // Ranked every render on purpose: `commands` is rebuilt each App render, and a memo would keep
  // stale closures (e.g. an old activeTabId) for the command that ends up running.
  const items = rankPaletteItems(commands, query, recent);

  useEffect(() => setSelectedIndex(0), [query]);
  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    (listRef.current?.children[selectedIndex] as HTMLElement | undefined)?.scrollIntoView?.({
      block: "nearest",
    });
  }, [selectedIndex]);

  function closeAndRestoreFocus() {
    onClose();
    const el = previousFocus.current;
    if (el instanceof HTMLElement) setTimeout(() => el.focus(), 0);
  }

  function run(command: Command) {
    onClose();
    saveRecent(pushRecent(loadRecent(), command.id));
    command.run();
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (items.length) setSelectedIndex((i) => (i + 1) % items.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length) setSelectedIndex((i) => (i - 1 + items.length) % items.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = items[selectedIndex];
      if (target) run(target.command);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeAndRestoreFocus();
    }
  }

  return (
    <div className="modal-overlay palette-overlay" onClick={closeAndRestoreFocus}>
      <div className="modal quick-open-modal command-palette" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="quick-open-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Digite um comando…"
        />
        <ul className="quick-open-list" ref={listRef}>
          {items.length === 0 && <li className="quick-open-empty">Nenhum comando encontrado.</li>}
          {items.map(({ command, matches }, index) => (
            <li
              key={command.id}
              className={index === selectedIndex ? "active" : ""}
              onMouseEnter={() => setSelectedIndex(index)}
              onClick={() => run(command)}
            >
              <span className="palette-title">
                <Highlighted text={paletteText(command)} matches={matches} />
              </span>
              {command.shortcut && <kbd className="palette-shortcut">{command.shortcut}</kbd>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default CommandPalette;
