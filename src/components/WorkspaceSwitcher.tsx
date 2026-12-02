import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Layers } from "lucide-react";
import { Icon } from "./Icon";
import { nextEnabledIndex } from "../utils/menuNav";
import { activeWorkspace, setActiveWorkspace, updateWorkspaces, useWorkspaces } from "../utils/workspaces";

interface WorkspaceSwitcherProps {
  onManage: () => void;
  /** Incrementing this number opens the dropdown (used by the "Trocar workspace…" command). */
  openRequest?: number;
}

/** Title bar workspace selector: a chip with the active workspace and a dropdown to switch. */
function WorkspaceSwitcher({ onManage, openRequest = 0 }: WorkspaceSwitcherProps) {
  const state = useWorkspaces();
  const active = activeWorkspace(state);
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const count = state.workspaces.length; // last item (index === count) is "Gerenciar workspaces…"
  const items = Array.from({ length: count + 1 }, (_, i) => ({ label: String(i) }));

  function openMenu() {
    setFocused(Math.max(0, state.workspaces.findIndex((w) => w.id === active.id)));
    setOpen(true);
  }

  function close(restoreFocus: boolean) {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  }

  function choose(index: number) {
    if (index >= count) {
      setOpen(false);
      onManage();
      return;
    }
    close(true);
    const id = state.workspaces[index].id;
    if (id !== active.id) updateWorkspaces((s) => setActiveWorkspace(s, id));
  }

  const firstRequest = useRef(openRequest);
  useEffect(() => {
    if (openRequest === firstRequest.current) return;
    openMenu();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest]);

  useEffect(() => {
    if (open) itemRefs.current[focused]?.focus();
  }, [open, focused]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = nextEnabledIndex(items, focused, event.key === "ArrowDown" ? 1 : -1);
      if (next >= 0) setFocused(next);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(focused);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div className="context-chip-wrap workspace-switcher" ref={rootRef} onDoubleClick={(e) => e.stopPropagation()}>
      <button
        ref={buttonRef}
        type="button"
        className="context-chip workspace-chip"
        title="Trocar workspace"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            openMenu();
          }
        }}
      >
        <Icon icon={Layers} size={12} />
        <span className="context-chip-text">{active.name}</span>
        <Icon icon={ChevronDown} size={12} />
      </button>
      {open && (
        <ul className="menu-dropdown context-chip-menu workspace-menu" role="menu" onKeyDown={handleKeyDown}>
          {state.workspaces.map((workspace, index) => (
            <li
              key={workspace.id}
              ref={(el) => {
                itemRefs.current[index] = el;
              }}
              role="menuitemradio"
              aria-checked={workspace.id === active.id}
              tabIndex={-1}
              className="menu-item"
              onMouseEnter={() => setFocused(index)}
              onClick={() => choose(index)}
            >
              <span className="menu-item-check">{workspace.id === active.id && <Icon icon={Check} size={12} />}</span>
              <span className="menu-item-label">{workspace.name}</span>
            </li>
          ))}
          <li className="menu-separator" role="separator" />
          <li
            ref={(el) => {
              itemRefs.current[count] = el;
            }}
            role="menuitem"
            tabIndex={-1}
            className="menu-item"
            onMouseEnter={() => setFocused(count)}
            onClick={() => choose(count)}
          >
            <span className="menu-item-check" />
            <span className="menu-item-label">Gerenciar workspaces…</span>
          </li>
        </ul>
      )}
    </div>
  );
}

export default WorkspaceSwitcher;
