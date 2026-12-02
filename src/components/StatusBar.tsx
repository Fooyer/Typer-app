import { AlertCircle, CheckCircle2, Lock } from "lucide-react";
import { useSyncExternalStore } from "react";
import { cursorStore } from "../utils/cursorStore";
import { Icon } from "./Icon";
import type { UpdaterStatus } from "../platform/types";
import {
  formatCompileStatus,
  formatCursor,
  type CompileStatus,
  type StatusContext,
} from "../utils/statusBar";

interface StatusBarProps {
  context: StatusContext | null;
  /** Cursor position (from cursorStore) is shown only for code tabs. */
  showCursor: boolean;
  readOnly: boolean;
  readOnlyReason?: string;
  compile: CompileStatus | null;
  agentBusy: boolean;
  version: string | null;
  updateStatus: UpdaterStatus | null;
  onOpenOutput: () => void;
  onInstallUpdate: () => void;
}

function StatusBar({
  context,
  showCursor,
  readOnly,
  readOnlyReason,
  compile,
  agentBusy,
  version,
  updateStatus,
  onOpenOutput,
  onInstallUpdate,
}: StatusBarProps) {
  const compileInfo = formatCompileStatus(compile, new Date());
  const cursor = useSyncExternalStore(cursorStore.subscribe, cursorStore.get);
  const cursorText = showCursor ? formatCursor(cursor) : null;

  return (
    <footer className="status-bar">
      <div className="status-bar-group">
        {context && (
          // data-env ("dev" | "test" | "prod") / --env-color are the environment colour hook (T3.1).
          <span
            className="status-item status-context"
            data-env=""
            title={`Conexão ${context.connectionName ?? "?"} · namespace ${context.namespace}`}
          >
            <span className="context-chip-dot" aria-hidden="true" />
            <span className="status-text">
              {context.connectionName ? `${context.connectionName} · ` : ""}
              {context.namespace}
            </span>
          </span>
        )}
        {readOnly && (
          <span className="status-item" title={readOnlyReason ?? "Documento somente leitura"}>
            <Icon icon={Lock} size={12} />
            <span>Somente leitura</span>
          </span>
        )}
        <div className="status-live" role="status" aria-live="polite">
          {compileInfo && (
            <button
              type="button"
              className={`status-item status-button status-${compileInfo.tone}`}
              title={compileInfo.title}
              onClick={onOpenOutput}
            >
              <Icon icon={compileInfo.tone === "ok" ? CheckCircle2 : AlertCircle} size={12} />
              <span>{compileInfo.label}</span>
            </button>
          )}
          {agentBusy && (
            <span className="status-item" title="Um agente está executando uma tarefa">
              <span className="status-spinner" aria-hidden="true" />
              <span>Agente trabalhando…</span>
            </span>
          )}
        </div>
      </div>
      <div className="status-bar-group">
        {cursorText && <span className="status-item">{cursorText}</span>}
        {updateStatus?.state === "downloading" && (
          <span className="status-item" title={`Baixando atualização… ${updateStatus.percent}%`}>
            Baixando atualização… {updateStatus.percent}%
          </span>
        )}
        {updateStatus?.state === "downloaded" ? (
          <button
            type="button"
            className="status-item status-button status-update"
            title={`Versão ${updateStatus.version} pronta para instalar`}
            onClick={onInstallUpdate}
          >
            Atualização pronta · Reiniciar
          </button>
        ) : (
          updateStatus?.state !== "downloading" &&
          version && <span className="status-item">v{version}</span>
        )}
      </div>
    </footer>
  );
}

export default StatusBar;
