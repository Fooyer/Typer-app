/**
 * Known class names of the browsed roots, fed by useRootDocuments whenever a root lists its
 * documents, so `##class(...)` completions can suggest real classes without a dedicated round trip.
 * Each root contributes its own set (keyed by the root); the getter returns the union.
 */
const sources = new Map<string, string[]>();
let union: string[] | null = [];

export function setKnownClassesFor(sourceKey: string, classNames: string[]): void {
  sources.set(sourceKey, classNames);
  union = null;
}

export function clearKnownClassesFor(sourceKey: string): void {
  if (sources.delete(sourceKey)) union = null;
}

/** Key of one root's contribution (connection + namespace). */
export function classSourceKey(connectionId: string, namespace: string): string {
  return `${connectionId}|${namespace}`;
}

/** Classes per source (only roots whose documents were listed). The map is a copy. */
export function getKnownClassesBySource(): Map<string, string[]> {
  return new Map(sources);
}

export function getKnownClasses(): string[] {
  if (!union) {
    const all = new Set<string>();
    for (const names of sources.values()) for (const name of names) all.add(name);
    union = [...all];
  }
  return union;
}
