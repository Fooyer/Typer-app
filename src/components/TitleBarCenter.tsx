import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Search } from "lucide-react";
import { Icon } from "./Icon";
import type { ServerContextInfo } from "./ConnectionsPanel";
import { nextEnabledIndex } from "../utils/menuNav";
import { environmentColor, useConnectionMeta } from "../utils/connectionMeta";
import { EnvTag } from "./EnvTag";

interface TitleBarCenterProps {
  context: ServerContextInfo | null;
  canBack: boolean;
  canForward: boolean;
  onBack: () => void;
  onForward: () => void;
  onOpenSearch: () => void;
  onChangeNamespace: (namespace: string) => void;
}

const stopDouble = (event: React.MouseEvent) => event.stopPropagation();

function NamespaceChip({
  context,
  onChangeNamespace,
}: {
  context: ServerContextInfo;
  onChangeNamespace: (namespace: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const items = context.namespaces.map((label) => ({ label }));
  const meta = useConnectionMeta(context.connectionId);

  function openMenu() {
    setFocused(Math.max(0, context.namespaces.indexOf(context.namespace)));
    setOpen(true);
  }

  function close(restoreFocus: boolean) {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  }

  function choose(namespace: string) {
    close(true);
    if (namespace !== context.namespace) onChangeNamespace(namespace);
  }

  useEffect(() => {
    if (!open) return;
    itemRefs.current[focused]?.focus();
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
      choose(context.namespaces[focused]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div className="context-chip-wrap" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="context-chip"
        data-env={meta?.environment ?? ""}
        style={meta ? ({ "--env-color": environmentColor(meta) } as React.CSSProperties) : undefined}
        title="Trocar namespace"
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
        <span className="context-chip-dot" aria-hidden="true" />
        <EnvTag meta={meta} />
        <span className="context-chip-text">
          {context.connectionName} · {context.namespace}
        </span>
        <Icon icon={ChevronDown} size={12} />
      </button>
      {open && (
        <ul className="menu-dropdown context-chip-menu" role="menu" onKeyDown={handleKeyDown}>
          {context.namespaces.map((namespace, index) => (
            <li
              key={namespace}
              ref={(el) => {
                itemRefs.current[index] = el;
              }}
              role="menuitemradio"
              aria-checked={namespace === context.namespace}
              tabIndex={-1}
              className="menu-item"
              onMouseEnter={() => setFocused(index)}
              onClick={() => choose(namespace)}
            >
              <span className="menu-item-check">
                {namespace === context.namespace && <Icon icon={Check} size={12} />}
              </span>
              <span className="menu-item-label">{namespace}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Title bar centre: back/forward, the Command Center (opens Quick Open) and the context chip. */
function TitleBarCenter({
  context,
  canBack,
  canForward,
  onBack,
  onForward,
  onOpenSearch,
  onChangeNamespace,
}: TitleBarCenterProps) {
  const scope = context ? `${context.connectionName} / ${context.namespace}` : "";
  return (
    <div className="titlebar-center" onDoubleClick={stopDouble}>
      <button
        type="button"
        className="titlebar-icon-button"
        title="Voltar (Alt+←)"
        aria-label="Voltar"
        disabled={!canBack}
        onClick={onBack}
      >
        <Icon icon={ArrowLeft} size={14} />
      </button>
      <button
        type="button"
        className="titlebar-icon-button"
        title="Avançar (Alt+→)"
        aria-label="Avançar"
        disabled={!canForward}
        onClick={onForward}
      >
        <Icon icon={ArrowRight} size={14} />
      </button>
      <button type="button" className="command-center" title="Buscar classe (Ctrl+O)" onClick={onOpenSearch}>
        <Icon icon={Search} size={13} />
        <span className="command-center-text">{scope ? `Buscar… — ${scope}` : "Buscar…"}</span>
      </button>
      {context && <NamespaceChip context={context} onChangeNamespace={onChangeNamespace} />}
    </div>
  );
}

export default TitleBarCenter;
