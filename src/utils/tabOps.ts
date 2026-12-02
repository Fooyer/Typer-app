/** Pure helpers for tab-bar operations (bulk close, cycling, reorder). */

export type CloseScope = "others" | "right" | "all";

/** Ids of the tabs a bulk close should remove, relative to `targetId`. */
export function tabIdsToClose(
  tabs: readonly { id: string }[],
  targetId: string,
  scope: CloseScope,
): string[] {
  const index = tabs.findIndex((t) => t.id === targetId);
  if (scope === "all") return tabs.map((t) => t.id);
  if (index < 0) return [];
  if (scope === "others") return tabs.filter((t) => t.id !== targetId).map((t) => t.id);
  return tabs.slice(index + 1).map((t) => t.id);
}

/** Active tab id after closing `closedIds`: keeps it if it survives, else the nearest remaining
 * tab (right first, then left), or null when nothing remains. */
export function nextActiveAfterClose(
  tabs: readonly { id: string }[],
  closedIds: readonly string[],
  activeId: string | null,
): string | null {
  if (activeId === null) return null;
  const closed = new Set(closedIds);
  if (!closed.has(activeId)) return activeId;
  const index = tabs.findIndex((t) => t.id === activeId);
  for (let i = index + 1; i < tabs.length; i++) if (!closed.has(tabs[i].id)) return tabs[i].id;
  for (let i = index - 1; i >= 0; i--) if (!closed.has(tabs[i].id)) return tabs[i].id;
  return null;
}

/** Next (direction 1) or previous (-1) tab id in bar order, wrapping around. */
export function cycleTabId(
  tabs: readonly { id: string }[],
  activeId: string | null,
  direction: 1 | -1,
): string | null {
  if (tabs.length === 0) return null;
  const index = tabs.findIndex((t) => t.id === activeId);
  if (index < 0) return tabs[0].id;
  return tabs[(index + direction + tabs.length) % tabs.length].id;
}

/** Returns a copy of `list` with the item at `fromIndex` moved to `toIndex`. */
export function moveItem<T>(list: readonly T[], fromIndex: number, toIndex: number): T[] {
  const copy = [...list];
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= copy.length ||
    toIndex >= copy.length
  )
    return copy;
  const [item] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, item);
  return copy;
}
