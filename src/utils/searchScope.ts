// Scope of Quick Open and Find in Files: the current root, all roots of the active workspace, or
// one specific root. Pure helpers (scope resolution, persisted choice, grouping, quick-open entries).
import { classSourceKey } from "../monaco/classIndex";
import { rootHeaderLabel } from "./explorerRoots";

export type ScopeValue = "current" | "all" | `root:${string}`;

export interface ScopeRoot {
  id: string;
  connectionId: string;
  namespace: string;
  label?: string;
}

export interface ScopeTarget {
  connectionId: string;
  namespace: string;
  label: string;
}

export interface ScopeContext {
  connectionId: string;
  namespace: string;
}

export interface ScopeProfile {
  id: string;
  name?: string;
  host: string;
  port: number;
}

export const QUICK_OPEN_SCOPE_KEY = "typer.quickOpenScope";
export const SEARCH_SCOPE_KEY = "typer.searchScope";

/** "Connection · NAMESPACE", or the root's own label when the workspace root has one. */
export function rootLabelFor(
  connectionId: string,
  namespace: string,
  roots: ScopeRoot[],
  profiles: ScopeProfile[],
): string {
  const root = roots.find((r) => r.connectionId === connectionId && r.namespace === namespace) ?? {
    id: "",
    connectionId,
    namespace,
  };
  return rootHeaderLabel(
    root,
    profiles.find((p) => p.id === connectionId),
  ).text;
}

/** Any unrecognised value becomes "current". */
export function parseScope(raw: unknown): ScopeValue {
  if (raw === "current" || raw === "all") return raw;
  if (typeof raw === "string" && raw.startsWith("root:") && raw.length > 5) return raw as ScopeValue;
  return "current";
}

/** A remembered root that no longer exists in the workspace falls back to "current". */
export function normalizeScope(scope: ScopeValue, roots: ScopeRoot[]): ScopeValue {
  if (scope.startsWith("root:") && !roots.some((r) => `root:${r.id}` === scope)) return "current";
  return scope;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readStoredScope(key: string, storage: StorageLike | null = defaultStorage()): ScopeValue {
  try {
    return parseScope(storage?.getItem(key));
  } catch {
    return "current";
  }
}

export function saveStoredScope(key: string, scope: ScopeValue, storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(key, scope);
  } catch {
    // best effort
  }
}

export function scopeOptions(
  roots: ScopeRoot[],
  labelOf: (connectionId: string, namespace: string) => string,
): { value: ScopeValue; label: string }[] {
  return [
    { value: "current", label: "Raiz atual" },
    { value: "all", label: "Todas as raízes" },
    ...roots.map((r) => ({
      value: `root:${r.id}` as ScopeValue,
      label: labelOf(r.connectionId, r.namespace),
    })),
  ];
}

/** The roots (connection + namespace) a scope covers. "Current" without a context is empty. */
export function resolveScope(
  scope: ScopeValue,
  roots: ScopeRoot[],
  active: ScopeContext | null,
  labelOf: (connectionId: string, namespace: string) => string,
): ScopeTarget[] {
  const toTarget = (connectionId: string, namespace: string): ScopeTarget => ({
    connectionId,
    namespace,
    label: labelOf(connectionId, namespace),
  });
  if (scope === "all") {
    const seen = new Set<string>();
    const targets: ScopeTarget[] = [];
    for (const r of roots) {
      const key = classSourceKey(r.connectionId, r.namespace);
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push(toTarget(r.connectionId, r.namespace));
    }
    return targets;
  }
  if (scope.startsWith("root:")) {
    const root = roots.find((r) => `root:${r.id}` === scope);
    if (root) return [toTarget(root.connectionId, root.namespace)];
  }
  return active ? [toTarget(active.connectionId, active.namespace)] : [];
}

export interface RootMatch {
  connectionId: string;
  namespace: string;
  rootLabel: string;
}

export function groupMatchesByRoot<T extends RootMatch>(
  matches: T[],
): { key: string; connectionId: string; namespace: string; rootLabel: string; matches: T[] }[] {
  const byRoot = new Map<
    string,
    { key: string; connectionId: string; namespace: string; rootLabel: string; matches: T[] }
  >();
  for (const match of matches) {
    const key = classSourceKey(match.connectionId, match.namespace);
    const group = byRoot.get(key);
    if (group) group.matches.push(match);
    else
      byRoot.set(key, {
        key,
        connectionId: match.connectionId,
        namespace: match.namespace,
        rootLabel: match.rootLabel,
        matches: [match],
      });
  }
  return [...byRoot.values()];
}

export interface QuickOpenEntry {
  className: string;
  connectionId: string;
  namespace: string;
  /** Root label shown dimmed on the right; only set when the scope covers several roots. */
  hint?: string;
}

/** One entry per (class, root), sorted by class then root order. `unloaded` lists the labels of
 * scope roots whose classes were never listed (not expanded in the explorer yet). */
export function buildQuickOpenEntries(
  targets: ScopeTarget[],
  classesBySource: Map<string, string[]>,
): { entries: QuickOpenEntry[]; unloaded: string[] } {
  const entries: (QuickOpenEntry & { order: number })[] = [];
  const unloaded: string[] = [];
  targets.forEach((target, order) => {
    const names = classesBySource.get(classSourceKey(target.connectionId, target.namespace));
    if (!names) {
      unloaded.push(target.label);
      return;
    }
    for (const className of names) {
      entries.push({
        className,
        connectionId: target.connectionId,
        namespace: target.namespace,
        hint: targets.length > 1 ? target.label : undefined,
        order,
      });
    }
  });
  entries.sort((a, b) => a.className.localeCompare(b.className) || a.order - b.order);
  return { entries: entries.map(({ order: _order, ...entry }) => entry), unloaded };
}
