// Workspace model: a workspace is a named list of roots (connection + namespace). Pure, immutable
// functions over `WorkspaceState` (every change returns a new state, or the same object when it is
// a no-op), plus defensive localStorage persistence in the style of connectionMeta.ts / session.ts.
// Front end only — the backend profile is untouched.
import { useSyncExternalStore } from "react";
import { loadSession, type SessionState } from "./session";

export const WORKSPACES_KEY = "typer.workspaces";
export const DEFAULT_WORKSPACE_NAME = "Padrão";

export interface WorkspaceRoot {
  id: string;
  connectionId: string;
  namespace: string;
  label?: string;
  readOnly?: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  roots: WorkspaceRoot[];
}

export interface WorkspaceState {
  workspaces: Workspace[];
  activeId: string;
}

export type IdGenerator = () => string;

/** `crypto.randomUUID()` when available, otherwise a time + random fallback. */
export const defaultIdGenerator: IdGenerator = () => {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    // fall through
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

export type NewRoot = Pick<WorkspaceRoot, "connectionId" | "namespace" | "label" | "readOnly">;
export interface LastConnection {
  connectionId: string;
  namespace: string;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function mapWorkspace(state: WorkspaceState, id: string, fn: (w: Workspace) => Workspace | null): WorkspaceState {
  const index = state.workspaces.findIndex((w) => w.id === id);
  if (index < 0) return state;
  const updated = fn(state.workspaces[index]);
  if (!updated) return state;
  const workspaces = state.workspaces.slice();
  workspaces[index] = updated;
  return { ...state, workspaces };
}

function hasRoot(roots: WorkspaceRoot[], connectionId: string, namespace: string, exceptId?: string): boolean {
  return roots.some((r) => r.id !== exceptId && r.connectionId === connectionId && r.namespace === namespace);
}

function buildRoot(id: string, root: NewRoot): WorkspaceRoot {
  const out: WorkspaceRoot = { id, connectionId: root.connectionId, namespace: root.namespace };
  if (root.label) out.label = root.label;
  if (root.readOnly) out.readOnly = true;
  return out;
}

// ---- Workspace operations -------------------------------------------------------------------

/** Appends a workspace and makes it the active one. Blank names are ignored. */
export function createWorkspace(
  state: WorkspaceState,
  name: string,
  idGen: IdGenerator = defaultIdGenerator,
): WorkspaceState {
  const trimmed = name.trim();
  if (!trimmed) return state;
  const workspace: Workspace = { id: idGen(), name: trimmed, roots: [] };
  return { workspaces: [...state.workspaces, workspace], activeId: workspace.id };
}

export function renameWorkspace(state: WorkspaceState, id: string, name: string): WorkspaceState {
  const trimmed = name.trim();
  if (!trimmed) return state;
  return mapWorkspace(state, id, (w) => (w.name === trimmed ? null : { ...w, name: trimmed }));
}

/**
 * Removes a workspace. The last remaining one cannot be deleted. When the active workspace is
 * deleted, the previous neighbour becomes active (or the next one if it was first).
 */
export function deleteWorkspace(state: WorkspaceState, id: string): WorkspaceState {
  const index = state.workspaces.findIndex((w) => w.id === id);
  if (index < 0 || state.workspaces.length <= 1) return state;
  const workspaces = state.workspaces.filter((w) => w.id !== id);
  if (state.activeId !== id) return { ...state, workspaces };
  return { workspaces, activeId: workspaces[Math.max(0, index - 1)].id };
}

export function setActiveWorkspace(state: WorkspaceState, id: string): WorkspaceState {
  if (state.activeId === id || !state.workspaces.some((w) => w.id === id)) return state;
  return { ...state, activeId: id };
}

/** The active workspace (falls back to the first if `activeId` is stale). */
export function activeWorkspace(state: WorkspaceState): Workspace {
  return state.workspaces.find((w) => w.id === state.activeId) ?? state.workspaces[0];
}

// ---- Root operations ------------------------------------------------------------------------

/** Adds a root; unchanged state if the workspace is unknown, fields are empty, or it duplicates one. */
export function addRoot(
  state: WorkspaceState,
  workspaceId: string,
  root: NewRoot,
  idGen: IdGenerator = defaultIdGenerator,
): WorkspaceState {
  if (!isNonEmptyString(root.connectionId) || !isNonEmptyString(root.namespace)) return state;
  return mapWorkspace(state, workspaceId, (w) =>
    hasRoot(w.roots, root.connectionId, root.namespace)
      ? null
      : { ...w, roots: [...w.roots, buildRoot(idGen(), root)] },
  );
}

export function removeRoot(state: WorkspaceState, workspaceId: string, rootId: string): WorkspaceState {
  return mapWorkspace(state, workspaceId, (w) =>
    w.roots.some((r) => r.id === rootId) ? { ...w, roots: w.roots.filter((r) => r.id !== rootId) } : null,
  );
}

/**
 * Patches label / readOnly / namespace. An empty label or `readOnly: false` clears the field. A
 * namespace change that would duplicate another root of the workspace is refused.
 */
export function updateRoot(
  state: WorkspaceState,
  workspaceId: string,
  rootId: string,
  patch: Partial<Pick<WorkspaceRoot, "label" | "readOnly" | "namespace">>,
): WorkspaceState {
  return mapWorkspace(state, workspaceId, (w) => {
    const current = w.roots.find((r) => r.id === rootId);
    if (!current) return null;
    const namespace = patch.namespace ?? current.namespace;
    if (!isNonEmptyString(namespace)) return null;
    if (hasRoot(w.roots, current.connectionId, namespace, rootId)) return null;
    const label = "label" in patch ? patch.label?.trim() : current.label;
    const readOnly = "readOnly" in patch ? patch.readOnly : current.readOnly;
    const next = buildRoot(rootId, { connectionId: current.connectionId, namespace, label, readOnly });
    return { ...w, roots: w.roots.map((r) => (r.id === rootId ? next : r)) };
  });
}

/** Removes roots whose connection no longer exists. Returns the same state if nothing changed. */
export function pruneConnections(state: WorkspaceState, existingConnectionIds: Iterable<string>): WorkspaceState {
  const existing = new Set(existingConnectionIds);
  let changed = false;
  const workspaces = state.workspaces.map((w) => {
    const roots = w.roots.filter((r) => existing.has(r.connectionId));
    if (roots.length === w.roots.length) return w;
    changed = true;
    return { ...w, roots };
  });
  return changed ? { ...state, workspaces } : state;
}

// ---- Migration ------------------------------------------------------------------------------

/** The session does not store a "last connection"; derive it from the active (else last) code tab. */
export function lastConnectionFromSession(session: SessionState): LastConnection | null {
  const active = session.activeIndex !== null ? session.tabs[session.activeIndex] : undefined;
  const code =
    active?.kind === "code" ? active : [...session.tabs].reverse().find((tab) => tab.kind === "code");
  return code?.kind === "code" ? { connectionId: code.connectionId, namespace: code.namespace } : null;
}

/** First-run state: a "Padrão" workspace, with the last session's connection as its only root. */
export function migrateWorkspaces(
  lastSession: LastConnection | null,
  idGen: IdGenerator = defaultIdGenerator,
): WorkspaceState {
  const empty: WorkspaceState = { workspaces: [{ id: idGen(), name: DEFAULT_WORKSPACE_NAME, roots: [] }], activeId: "" };
  empty.activeId = empty.workspaces[0].id;
  return lastSession ? addRoot(empty, empty.activeId, lastSession, idGen) : empty;
}

// ---- Persistence ----------------------------------------------------------------------------

export interface WorkspaceStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): WorkspaceStorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function sanitizeRoot(value: unknown, idGen: IdGenerator): WorkspaceRoot | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  if (!isNonEmptyString(r.connectionId) || !isNonEmptyString(r.namespace)) return null;
  return buildRoot(isNonEmptyString(r.id) ? r.id : idGen(), {
    connectionId: r.connectionId,
    namespace: r.namespace,
    label: isNonEmptyString(r.label) ? r.label : undefined,
    readOnly: r.readOnly === true,
  });
}

/** Parses stored JSON into a valid state, or null if nothing usable is in it. */
export function parseWorkspaces(raw: string | null, idGen: IdGenerator = defaultIdGenerator): WorkspaceState | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const obj = data as Record<string, unknown>;
  if (!Array.isArray(obj.workspaces)) return null;

  const workspaces: Workspace[] = [];
  const seenIds = new Set<string>();
  for (const item of obj.workspaces) {
    if (!item || typeof item !== "object") continue;
    const w = item as Record<string, unknown>;
    if (!isNonEmptyString(w.id) || seenIds.has(w.id)) continue;
    const name = typeof w.name === "string" ? w.name.trim() : "";
    if (!name) continue;
    const roots: WorkspaceRoot[] = [];
    const seenRootIds = new Set<string>();
    for (const rawRoot of Array.isArray(w.roots) ? w.roots : []) {
      const root = sanitizeRoot(rawRoot, idGen);
      if (!root || seenRootIds.has(root.id) || hasRoot(roots, root.connectionId, root.namespace)) continue;
      seenRootIds.add(root.id);
      roots.push(root);
    }
    seenIds.add(w.id);
    workspaces.push({ id: w.id, name, roots });
  }
  if (!workspaces.length) return null;
  const activeId =
    typeof obj.activeId === "string" && seenIds.has(obj.activeId) ? obj.activeId : workspaces[0].id;
  return { workspaces, activeId };
}

export interface LoadWorkspacesOptions {
  storage?: WorkspaceStorageLike | null;
  idGen?: IdGenerator;
  /** Used only when migrating (nothing valid saved). Defaults to the persisted session's last connection. */
  lastSession?: LastConnection | null;
}

export function loadWorkspaces(options: LoadWorkspacesOptions = {}): WorkspaceState {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const idGen = options.idGen ?? defaultIdGenerator;
  try {
    const parsed = parseWorkspaces(storage ? storage.getItem(WORKSPACES_KEY) : null, idGen);
    if (parsed) return parsed;
  } catch {
    // Storage unreadable — fall through to migration.
  }
  let last = options.lastSession;
  if (last === undefined) {
    try {
      last = lastConnectionFromSession(loadSession());
    } catch {
      last = null;
    }
  }
  return migrateWorkspaces(last, idGen);
}

export function saveWorkspaces(state: WorkspaceState, storage: WorkspaceStorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(WORKSPACES_KEY, JSON.stringify(state));
  } catch {
    // Storage full/unavailable — workspaces just won't persist.
  }
}

// ---- Store + hook ---------------------------------------------------------------------------

const listeners = new Set<() => void>();
let current: WorkspaceState | null = null;

function ensureLoaded(): WorkspaceState {
  if (!current) {
    current = loadWorkspaces();
    // Persist right away so a migrated (or sanitized) state keeps stable ids across restarts.
    saveWorkspaces(current);
  }
  return current;
}

export function subscribeWorkspaces(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWorkspaces(): WorkspaceState {
  return ensureLoaded();
}

/** Applies a pure transition (e.g. `s => addRoot(s, id, root)`), persists and notifies on change. */
export function updateWorkspaces(transition: (state: WorkspaceState) => WorkspaceState): WorkspaceState {
  const before = ensureLoaded();
  const after = transition(before);
  if (after === before) return before;
  current = after;
  saveWorkspaces(after);
  listeners.forEach((listener) => listener());
  return after;
}

/** React hook: the current workspace state, re-rendering when it changes. */
export function useWorkspaces(): WorkspaceState {
  return useSyncExternalStore(subscribeWorkspaces, getWorkspaces);
}
