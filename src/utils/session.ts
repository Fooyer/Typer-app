// Persisted workbench layout + open tabs, restored on startup. Pure parsing/serialization lives here
// (testable without a DOM); App.tsx owns the restore flow. Only references are stored — never
// document content: code tabs are refetched from the server, so unsaved edits are not restored.
// Mirrors the localStorage pattern of themePreference.ts / accentPreference.ts.
import { DEFAULT_ACTIVITY_VIEW, isActivityView, type ActivityView } from "./activityView";

export const SESSION_STORAGE_KEY = "typer.session";
export const SESSION_VERSION = 1;

export const SIDEBAR_WIDTH_RANGE = { min: 180, max: 600, fallback: 280 };
export const OUTPUT_HEIGHT_RANGE = { min: 80, max: 600, fallback: 200 };
/** Safety cap so a corrupt/huge entry can't make startup fetch hundreds of documents. */
export const MAX_SESSION_TABS = 50;

export type SessionTab =
  | { kind: "code"; connectionId: string; namespace: string; docName: string }
  | { kind: "spec"; path: string }
  | { kind: "sql"; query: string; connectionId?: string; namespace?: string };

export interface SessionState {
  version: typeof SESSION_VERSION;
  sidebarWidth: number;
  /** Whether the sidebar (Conexões/Explorer/Specs) is shown. */
  sidebarOpen: boolean;
  outputHeight: number;
  outputOpen: boolean;
  tabs: SessionTab[];
  /** Index into `tabs` of the active tab, or null (e.g. the Welcome tab was active). */
  activeIndex: number | null;
  /** Activity bar view shown in the sidebar. */
  activeView: ActivityView;
}

export const DEFAULT_SESSION: SessionState = {
  version: SESSION_VERSION,
  sidebarWidth: SIDEBAR_WIDTH_RANGE.fallback,
  sidebarOpen: true,
  outputHeight: OUTPUT_HEIGHT_RANGE.fallback,
  outputOpen: true,
  tabs: [],
  activeIndex: null,
  activeView: DEFAULT_ACTIVITY_VIEW,
};

/** The subset of `Storage` used here, so tests can inject an in-memory one. */
export interface SessionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): SessionStorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function clampSize(value: unknown, range: { min: number; max: number; fallback: number }): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return range.fallback;
  return Math.min(range.max, Math.max(range.min, Math.round(value)));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function parseTab(raw: unknown): SessionTab | null {
  if (typeof raw !== "object" || raw === null) return null;
  const tab = raw as Record<string, unknown>;
  if (tab.kind === "code") {
    if (isNonEmptyString(tab.connectionId) && isNonEmptyString(tab.namespace) && isNonEmptyString(tab.docName))
      return { kind: "code", connectionId: tab.connectionId, namespace: tab.namespace, docName: tab.docName };
    return null;
  }
  if (tab.kind === "spec") {
    return isNonEmptyString(tab.path) ? { kind: "spec", path: tab.path } : null;
  }
  if (tab.kind === "sql") {
    if (typeof tab.query !== "string") return null;
    // Root is optional: sessions saved before T3.5c have none.
    return isNonEmptyString(tab.connectionId) && isNonEmptyString(tab.namespace)
      ? { kind: "sql", query: tab.query, connectionId: tab.connectionId, namespace: tab.namespace }
      : { kind: "sql", query: tab.query };
  }
  return null;
}

export function serializeSession(state: SessionState): string {
  return JSON.stringify(state);
}

/** Defensive: any corrupt/old/unknown-version input yields the default session. */
export function parseSession(raw: string | null): SessionState {
  if (!raw) return { ...DEFAULT_SESSION, tabs: [] };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_SESSION, tabs: [] };
  }
  if (typeof data !== "object" || data === null) return { ...DEFAULT_SESSION, tabs: [] };
  const obj = data as Record<string, unknown>;
  if (obj.version !== SESSION_VERSION) return { ...DEFAULT_SESSION, tabs: [] };

  // Parse tabs keeping a map from old index to new so activeIndex survives dropped entries.
  const rawTabs = Array.isArray(obj.tabs) ? obj.tabs.slice(0, MAX_SESSION_TABS) : [];
  const tabs: SessionTab[] = [];
  const indexMap = new Map<number, number>();
  rawTabs.forEach((rawTab, oldIndex) => {
    const tab = parseTab(rawTab);
    if (!tab) return;
    indexMap.set(oldIndex, tabs.length);
    tabs.push(tab);
  });

  const rawActive = obj.activeIndex;
  const activeIndex =
    typeof rawActive === "number" && Number.isInteger(rawActive) ? (indexMap.get(rawActive) ?? null) : null;

  return {
    version: SESSION_VERSION,
    sidebarWidth: clampSize(obj.sidebarWidth, SIDEBAR_WIDTH_RANGE),
    sidebarOpen: typeof obj.sidebarOpen === "boolean" ? obj.sidebarOpen : DEFAULT_SESSION.sidebarOpen,
    outputHeight: clampSize(obj.outputHeight, OUTPUT_HEIGHT_RANGE),
    outputOpen: typeof obj.outputOpen === "boolean" ? obj.outputOpen : DEFAULT_SESSION.outputOpen,
    tabs,
    activeIndex,
    activeView: isActivityView(obj.activeView) ? obj.activeView : DEFAULT_ACTIVITY_VIEW,
  };
}

export function loadSession(storage: SessionStorageLike | null = defaultStorage()): SessionState {
  try {
    return parseSession(storage ? storage.getItem(SESSION_STORAGE_KEY) : null);
  } catch {
    return { ...DEFAULT_SESSION, tabs: [] };
  }
}

export function saveSession(state: SessionState, storage: SessionStorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(SESSION_STORAGE_KEY, serializeSession(state));
  } catch {
    // Storage full/unavailable — the session just won't be restored next time.
  }
}

export interface SessionSaver {
  /** Queues `state`; only the latest one queued within `delayMs` is written. */
  schedule(state: SessionState): void;
  /** Writes the pending state now (e.g. on `beforeunload`). No-op if nothing is pending. */
  flush(): void;
  /** Drops the pending state without writing. */
  cancel(): void;
}

export function createSessionSaver(
  delayMs = 400,
  storage: SessionStorageLike | null = defaultStorage(),
): SessionSaver {
  let pending: SessionState | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function clear() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }
  function flush() {
    clear();
    if (!pending) return;
    const state = pending;
    pending = null;
    saveSession(state, storage);
  }
  return {
    schedule(state) {
      pending = state;
      clear();
      timer = setTimeout(flush, delayMs);
    },
    flush,
    cancel() {
      clear();
      pending = null;
    },
  };
}
