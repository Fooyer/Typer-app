// Pure helpers for T3.6 production safety: prod detection, read-only roots and the in-memory
// "don't ask again this session" set. No React / storage here so it stays trivially testable.
import type { ConnectionMeta } from "./connectionMeta";

export const ROOT_READ_ONLY_REASON = "Raiz marcada como só leitura no workspace";

export function isProdEnvironment(meta: Pick<ConnectionMeta, "environment"> | undefined): boolean {
  return meta?.environment === "prod";
}

interface RootLike {
  connectionId: string;
  namespace: string;
  readOnly?: boolean;
}

export function findRoot<T extends RootLike>(
  roots: readonly T[],
  connectionId: string | undefined,
  namespace: string | undefined,
): T | undefined {
  if (!connectionId || !namespace) return undefined;
  return roots.find((r) => r.connectionId === connectionId && r.namespace === namespace);
}

interface TabLike {
  connectionId?: string;
  namespace?: string;
  readOnly?: boolean;
  readOnlyReason?: string;
}

/** Server read-only OR root read-only; the root's reason wins when the root is read-only. */
export function effectiveReadOnly(
  tab: TabLike,
  roots: readonly RootLike[] | undefined,
): { readOnly: boolean; reason: string | undefined } {
  const root = roots ? findRoot(roots, tab.connectionId, tab.namespace) : undefined;
  if (root?.readOnly) return { readOnly: true, reason: ROOT_READ_ONLY_REASON };
  return { readOnly: !!tab.readOnly, reason: tab.readOnlyReason };
}

export interface SessionSkips {
  skip(connectionId: string): void;
  has(connectionId: string): boolean;
}

export function createSessionSkips(): SessionSkips {
  const ids = new Set<string>();
  return { skip: (id) => void ids.add(id), has: (id) => ids.has(id) };
}

export function shouldConfirmProd(
  meta: Pick<ConnectionMeta, "environment"> | undefined,
  connectionId: string,
  skips: SessionSkips,
): boolean {
  return isProdEnvironment(meta) && !skips.has(connectionId);
}
