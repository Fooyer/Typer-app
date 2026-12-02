// Pure helpers for the workspace manager UI (validation and labels).
import type { Workspace, WorkspaceRoot } from "./workspaces";

const norm = (name: string) => name.trim().toLocaleLowerCase();

/** Error message for a workspace name, or null when valid. `exceptId` skips the one being renamed. */
export function validateWorkspaceName(name: string, all: Workspace[], exceptId?: string): string | null {
  if (!name.trim()) return "Informe um nome";
  if (all.some((w) => w.id !== exceptId && norm(w.name) === norm(name))) {
    return "Já existe um workspace com esse nome";
  }
  return null;
}

/** Error message for a root about to be added, or null when valid. */
export function validateNewRoot(
  roots: WorkspaceRoot[],
  connectionId: string,
  namespace: string,
): string | null {
  if (!connectionId) return "Escolha uma conexão";
  if (!namespace) return "Escolha um namespace";
  if (roots.some((r) => r.connectionId === connectionId && r.namespace === namespace)) {
    return "Já existe no workspace";
  }
  return null;
}

/** The connection's own namespace when the server lists it, else the first listed, else "". */
export function defaultNamespace(preferred: string | undefined, available: string[]): string {
  if (preferred && available.includes(preferred)) return preferred;
  return available[0] ?? "";
}

export function rootDescription(connectionName: string | undefined, namespace: string): string {
  return `${connectionName ?? "Conexão removida"} · ${namespace}`;
}
