import type { TreeNode } from "./documentTree";

// Which folders the user left expanded in the Explorer, per connection+namespace, kept in
// localStorage like the other src/utils/*Preference.ts modules. One JSON object maps
// "connectionId|namespace" -> folder paths.
const STORAGE_KEY = "typer.tree-expanded";

/** Most folder paths stored for one connection+namespace (extra paths are dropped). */
export const MAX_EXPANDED_PATHS = 2000;
/** Most connection+namespace entries kept; the least recently saved ones are dropped first. */
const MAX_ENTRIES = 50;

export interface TreeStateStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function treeStateKey(connectionId: string, namespace: string): string {
  return `${connectionId}|${namespace}`;
}

function defaultStorage(): TreeStateStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function readAll(storage: TreeStateStorage): Record<string, string[]> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, string[]> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (Array.isArray(value)) result[key] = value.filter((v): v is string => typeof v === "string");
    }
    return result;
  } catch {
    return {};
  }
}

export function loadExpandedFolders(
  key: string,
  storage: TreeStateStorage | null = defaultStorage(),
): Set<string> {
  if (!storage) return new Set();
  return new Set((readAll(storage)[key] ?? []).slice(0, MAX_EXPANDED_PATHS));
}

export function saveExpandedFolders(
  key: string,
  folders: Set<string>,
  storage: TreeStateStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    const all = readAll(storage);
    delete all[key];
    if (folders.size > 0) all[key] = [...folders].slice(0, MAX_EXPANDED_PATHS);
    const keys = Object.keys(all);
    for (const old of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) delete all[old];
    storage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Storage full/unavailable — the folders simply start collapsed next time.
  }
}

/** Paths of every folder that has at least one file matching `isMatch` (by doc name) below it. */
export function foldersContainingMatches(
  nodes: TreeNode[],
  isMatch: (docName: string) => boolean,
): Set<string> {
  const result = new Set<string>();
  const visit = (node: TreeNode): boolean => {
    if (node.type === "file") return isMatch(node.docName);
    let any = false;
    for (const child of node.children) if (visit(child)) any = true;
    if (any) result.add(node.path);
    return any;
  };
  nodes.forEach(visit);
  return result;
}

/** [start, end) of the part of `name` to highlight for a filter: the longest literal chunk between
 * glob wildcards (`*`, `?`), matched case-insensitively. Null when there is no such chunk in `name`
 * (empty filter, only wildcards, or no plain substring match) — then nothing is highlighted. */
export function matchRange(name: string, filter: string): [number, number] | null {
  const literal = filter
    .trim()
    .split(/[*?]+/)
    .reduce((best, chunk) => (chunk.length > best.length ? chunk : best), "");
  if (!literal) return null;
  const index = name.toLowerCase().indexOf(literal.toLowerCase());
  return index < 0 ? null : [index, index + literal.length];
}
