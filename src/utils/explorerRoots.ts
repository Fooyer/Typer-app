// Pure helpers for the multi-root explorer (which root is active, how a root header reads, which
// roots a connection+namespace event targets).

interface RootLike {
  id: string;
  connectionId: string;
  namespace: string;
  label?: string;
}

/** The active root id: the requested one if it still exists, else the first root, else null. */
export function resolveActiveRootId(roots: { id: string }[], requested: string | null): string | null {
  if (requested && roots.some((r) => r.id === requested)) return requested;
  return roots[0]?.id ?? null;
}

/** Header text "Connection · NAMESPACE". `missing` when the connection no longer exists. */
export function rootHeaderLabel(
  root: RootLike,
  connection: { name?: string; host: string; port: number } | undefined,
): { text: string; missing: boolean } {
  if (root.label) return { text: root.label, missing: !connection };
  if (!connection) return { text: `${root.connectionId} · ${root.namespace}`, missing: true };
  const name = connection.name || `${connection.host}:${connection.port}`;
  return { text: `${name} · ${root.namespace}`, missing: false };
}

export function findMatchingRoots<T extends RootLike>(roots: T[], connectionId: string, namespace: string): T[] {
  return roots.filter((r) => r.connectionId === connectionId && r.namespace === namespace);
}

/** Same roots, the active one first (so "prefer the active root" is just taking the first match). */
export function orderForActive<T extends { id: string }>(roots: T[], activeId: string | null): T[] {
  const active = roots.find((r) => r.id === activeId);
  return active ? [active, ...roots.filter((r) => r !== active)] : roots;
}
