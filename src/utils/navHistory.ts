/** Immutable back/forward history of editor locations (Alt+←/→). Entries are document-level, with
 * an optional line; `index` points at the current entry (-1 when empty). */
export interface NavLocation {
  connectionId: string;
  namespace: string;
  docName: string;
  line?: number;
}

export interface NavHistory {
  entries: NavLocation[];
  index: number;
}

export const NAV_HISTORY_CAP = 50;

export const emptyHistory = (): NavHistory => ({ entries: [], index: -1 });

export const currentLocation = (h: NavHistory): NavLocation | null => h.entries[h.index] ?? null;
export const canBack = (h: NavHistory): boolean => h.index > 0;
export const canForward = (h: NavHistory): boolean => h.index < h.entries.length - 1;

const sameDoc = (a: NavLocation, b: NavLocation) =>
  a.connectionId === b.connectionId && a.namespace === b.namespace && a.docName === b.docName;

/** Records a navigation: drops the forward stack, collapses repeats of the same spot. */
export function push(h: NavHistory, location: NavLocation, cap = NAV_HISTORY_CAP): NavHistory {
  const current = currentLocation(h);
  if (current && sameDoc(current, location)) {
    if (location.line === undefined || location.line === current.line) return h;
    if (current.line === undefined) {
      const entries = h.entries.slice(0, h.index);
      return { entries: [...entries, location], index: entries.length };
    }
  }
  let entries = [...h.entries.slice(0, h.index + 1), location];
  if (entries.length > cap) entries = entries.slice(entries.length - cap);
  return { entries, index: entries.length - 1 };
}

export const back = (h: NavHistory): NavHistory => (canBack(h) ? { ...h, index: h.index - 1 } : h);
export const forward = (h: NavHistory): NavHistory =>
  canForward(h) ? { ...h, index: h.index + 1 } : h;

/** Drops every entry of a document (e.g. it was deleted), keeping the cursor on the same entry. */
export function removeDocument(
  h: NavHistory,
  connectionId: string,
  namespace: string,
  docName: string,
): NavHistory {
  const target = { connectionId, namespace, docName };
  const entries: NavLocation[] = [];
  let index = -1;
  h.entries.forEach((entry, i) => {
    if (sameDoc(entry, target)) return;
    entries.push(entry);
    if (i <= h.index) index = entries.length - 1;
  });
  // The current entry itself was removed: land on the next survivor (or the last one).
  if (index < 0 && entries.length > 0) index = 0;
  return { entries, index };
}
