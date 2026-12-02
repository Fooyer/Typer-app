import { useEffect, useRef } from "react";

export type LogLevel = "info" | "success" | "warn" | "error";

export interface LogLine {
  id: number;
  time: string;
  level: LogLevel;
  message: string;
}

interface OutputPanelProps {
  lines: LogLine[];
  onClear: () => void;
  /** Whether the body below the header is collapsed. The header (tabs + actions) stays mounted and
   * in place either way — only the toggle's own label/icon and the `Limpar` button react to it —
   * so hiding/showing never swaps in a different bar. */
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

function OutputPanel({
  lines,
  onClear,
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
          <span className="output-panel-title">Saída</span>
        </div>
        <div className="output-panel-header-actions">
          {!collapsed && (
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
        style={{ display: collapsed ? "none" : "block" }}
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
    </div>
  );
}

export default OutputPanel;
