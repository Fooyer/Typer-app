// Per-connection metadata (environment + optional custom color), kept in localStorage by connectionId
// — front end only, the backend profile is untouched. Same defensive pattern as themePreference.ts:
// storage may be missing/full and stored JSON may be stale or hand-edited, so everything is validated
// on read and failures fall back to "no metadata".
import { useMemo, useSyncExternalStore } from "react";

export const CONNECTION_META_KEY = "typer.connection-meta";

export type Environment = "dev" | "test" | "prod";
export const ENVIRONMENTS: readonly Environment[] = ["dev", "test", "prod"];

export interface ConnectionMeta {
  environment: Environment;
  /** Custom `#rgb` / `#rrggbb` color; absent means "use the environment's default". */
  color?: string;
}

const DEFAULT_COLORS: Record<Environment, string> = {
  dev: "#16a34a",
  test: "#d97706",
  prod: "#dc2626",
};

export function isEnvironment(value: unknown): value is Environment {
  return typeof value === "string" && (ENVIRONMENTS as readonly string[]).includes(value);
}

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value);
}

export function environmentLabel(environment: Environment): string {
  return environment.toUpperCase();
}

export function environmentColor(meta: ConnectionMeta): string {
  return isHexColor(meta.color) ? meta.color : DEFAULT_COLORS[meta.environment];
}

/** Black or white, whichever contrasts better with the given hex background. */
export function readableTextColor(hex: string): "#000000" | "#ffffff" {
  const h = hex.slice(1);
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const channel = parseInt(full.slice(i, i + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.4 ? "#000000" : "#ffffff";
}

function sanitize(value: unknown): ConnectionMeta | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { environment, color } = value as Record<string, unknown>;
  if (!isEnvironment(environment)) return undefined;
  return isHexColor(color) ? { environment, color } : { environment };
}

function readAll(): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(CONNECTION_META_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, unknown>): void {
  try {
    if (Object.keys(all).length) localStorage.setItem(CONNECTION_META_KEY, JSON.stringify(all));
    else localStorage.removeItem(CONNECTION_META_KEY);
  } catch {
    // Storage full/unavailable — the tag just won't persist.
  }
}

const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version += 1;
  listeners.forEach((listener) => listener());
}

export function subscribeConnectionMeta(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getConnectionMeta(connectionId: string): ConnectionMeta | undefined {
  return sanitize(readAll()[connectionId]);
}

export function setConnectionMeta(connectionId: string, meta: ConnectionMeta): void {
  const clean = sanitize(meta);
  if (!clean) return;
  writeAll({ ...readAll(), [connectionId]: clean });
  notify();
}

export function removeConnectionMeta(connectionId: string): void {
  const all = readAll();
  if (!(connectionId in all)) return;
  delete all[connectionId];
  writeAll(all);
  notify();
}

/** React hook: the connection's metadata, re-rendering when it changes. */
export function useConnectionMeta(connectionId: string | null | undefined): ConnectionMeta | undefined {
  const current = useSyncExternalStore(subscribeConnectionMeta, () => version);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (connectionId ? getConnectionMeta(connectionId) : undefined), [connectionId, current]);
}
