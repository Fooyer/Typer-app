import { useEffect, useRef } from "react";
import SearchPanel, { type SearchMatch } from "./SearchPanel";

export type LogLevel = "info" | "success" | "warn" | "error";
export type OutputTab = "log" | "search";

export interface LogLine {
  id: number;
  time: string;
  level: LogLevel;
  message: string;
}

export interface SearchPanelState {
  query: string;
  onQueryChange: (value: string) => void;
  mask: string;
  onMaskChange: (value: string) => void;
  caseSensitive: boolean;
  onCaseSensitiveChange: (value: boolean) => void;
  onSearch: () => void;
  onCancel: () => void;
  running: boolean;
  status: string;
  results: SearchMatch[];
  onOpenResult: (docName: string, line: number) => void;
  focusToken: number;
}

interface OutputPanelProps {
  lines: LogLine[];
  onClear: () => void;
  activeTab: OutputTab;
  onActiveTabChange: (tab: OutputTab) => void;
  search: SearchPanelState;
  /** Whether the body below the header is collapsed. The header (tabs + actions) stays mounted and
   * in place either way — only the toggle's own label/icon and the `Limpar` button react to it —
   * so hiding/showing never swaps in a different bar. */
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

function OutputPanel({
  lines,
  onClear,
  activeTab,
  onActiveTabChange,
  search,
  collapsed,
  onToggleCollapsed,
}: OutputPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines]);

  return (
    <div className={`output-panel${collapsed ? " collapsed" : ""}`}>
      <div className="output-panel-header">
        <div className="output-panel-tabs">
          <button
            type="button"
            className={activeTab === "log" ? "active" : ""}
            onClick={() => onActiveTabChange("log")}
          >
            Saída
          </button>
          <button
            type="button"
            className={activeTab === "search" ? "active" : ""}
            onClick={() => onActiveTabChange("search")}
          >
            Pesquisar{search.results.length > 0 ? ` (${search.results.length})` : ""}
          </button>
        </div>
        <div className="output-panel-header-actions">
          {!collapsed && activeTab === "log" && (
            <button type="button" onClick={onClear}>
              Limpar
            </button>
          )}
          <button
            type="button"
            className="output-panel-hide"
            onClick={onToggleCollapsed}
            title={collapsed ? "Mostrar painel de saída" : "Ocultar painel de saída"}
          >
            <svg
              className={collapsed ? "output-panel-hide-icon collapsed" : "output-panel-hide-icon"}
              width="10"
              height="10"
              viewBox="0 0 10 10"
              aria-hidden="true"
            >
              <path
                d="M1.5 3.5l3.5 3.5 3.5-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {collapsed ? "Mostrar" : "Ocultar"}
          </button>
        </div>
      </div>
      <div
        className="output-panel-body"
        style={{ display: activeTab === "log" && !collapsed ? "block" : "none" }}
        ref={scrollRef}
      >
        {lines.length === 0 ? (
          <div className="output-line output-line-info">Nenhuma saída ainda.</div>
        ) : (
          lines.map((line) => (
            <div key={line.id} className={`output-line output-line-${line.level}`}>
              <span className="output-line-time">{line.time}</span> {line.message}
            </div>
          ))
        )}
      </div>
      <SearchPanel {...search} active={activeTab === "search"} />
    </div>
  );
}

export default OutputPanel;
