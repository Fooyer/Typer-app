export interface CursorInfo {
  line: number;
  column: number;
  selectionLength: number;
}

export interface CompileStatus {
  docName: string;
  ok: boolean;
  at: Date;
  errors?: number;
}

export type StatusTone = "ok" | "error";

export interface StatusContext {
  connectionId: string;
  /** null when the name isn't known (tab belongs to a connection other than the sidebar's). */
  connectionName: string | null;
  namespace: string;
}

export function formatCursor(pos: CursorInfo | null): string | null {
  if (!pos) return null;
  const base = `Ln ${pos.line}, Col ${pos.column}`;
  if (pos.selectionLength <= 0) return base;
  const noun = pos.selectionLength === 1 ? "selecionado" : "selecionados";
  return `${base} (${pos.selectionLength} ${noun})`;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function formatCompileStatus(
  status: CompileStatus | null,
  now: Date,
): { label: string; tone: StatusTone; title: string } | null {
  if (!status) return null;
  if (!status.ok) {
    const count = status.errors && status.errors > 0 ? ` (${status.errors})` : "";
    return {
      label: `Falha ao compilar${count}`,
      tone: "error",
      title: `Falha ao compilar ${status.docName}. Clique para abrir a saída.`,
    };
  }
  const recent = now.getTime() - status.at.getTime() < 60_000;
  const time = `${pad(status.at.getHours())}:${pad(status.at.getMinutes())}`;
  return {
    label: recent ? "Compilado agora" : `Compilado ${time}`,
    tone: "ok",
    title: `${status.docName} compilado às ${time}. Clique para abrir a saída.`,
  };
}

/** Active tab's connection/namespace wins; otherwise the sidebar's current context. */
export function resolveStatusContext(
  tab: { connectionId?: string; namespace?: string } | null,
  panel: { connectionId: string; connectionName: string; namespace: string } | null,
): StatusContext | null {
  if (tab?.connectionId && tab.namespace) {
    const sameConnection = panel?.connectionId === tab.connectionId;
    return {
      connectionId: tab.connectionId,
      connectionName: sameConnection ? panel.connectionName : null,
      namespace: tab.namespace,
    };
  }
  if (panel) {
    return {
      connectionId: panel.connectionId,
      connectionName: panel.connectionName,
      namespace: panel.namespace,
    };
  }
  return null;
}
