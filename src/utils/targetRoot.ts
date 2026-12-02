// Decides which root (connection + namespace) SQL / Agent actions should use: the active tab's
// root, the single workspace root, or a quick picker when it is ambiguous.
import type { ScopeRoot } from "./searchScope";

export interface TargetContext {
  connectionId?: string;
  namespace?: string;
}

export interface TargetRoot {
  connectionId: string;
  namespace: string;
}

export type TargetDecision =
  | ({ kind: "use" } & TargetRoot)
  | { kind: "ask"; roots: ScopeRoot[] }
  | { kind: "none" };

export function decideTargetRoot(tab: TargetContext | null | undefined, roots: ScopeRoot[]): TargetDecision {
  if (tab?.connectionId && tab.namespace) {
    return { kind: "use", connectionId: tab.connectionId, namespace: tab.namespace };
  }
  const seen = new Set<string>();
  const unique = roots.filter((root) => {
    const key = `${root.connectionId}|${root.namespace}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (unique.length === 0) return { kind: "none" };
  if (unique.length === 1) {
    return { kind: "use", connectionId: unique[0].connectionId, namespace: unique[0].namespace };
  }
  return { kind: "ask", roots: unique };
}
