import { splitSegments } from "./documentTree";

/** Minimal shape of a visible tree row, so the navigation logic can be tested without React. */
export interface NavRow {
  name: string;
  depth: number;
  isFolder: boolean;
  expanded: boolean;
}

export interface NavResult {
  index: number;
  /** Set when the key asks to expand/collapse the folder at `index`. */
  toggle?: "expand" | "collapse";
}

/** Index of the nearest previous row with a smaller depth (the parent folder), or -1. */
export function parentIndex(rows: NavRow[], index: number): number {
  const depth = rows[index]?.depth ?? 0;
  for (let i = index - 1; i >= 0; i--) {
    if (rows[i].depth < depth) return i;
  }
  return -1;
}

/** WAI-ARIA tree navigation for the arrow/Home/End keys. Returns null for any other key. */
export function nextIndexForKey(rows: NavRow[], index: number, key: string): NavResult | null {
  if (rows.length === 0) return null;
  const last = rows.length - 1;
  const current = Math.min(Math.max(index, 0), last);
  const row = rows[current];
  switch (key) {
    case "ArrowDown":
      return { index: Math.min(current + 1, last) };
    case "ArrowUp":
      return { index: Math.max(current - 1, 0) };
    case "Home":
      return { index: 0 };
    case "End":
      return { index: last };
    case "ArrowRight":
      if (!row.isFolder) return { index: current };
      if (!row.expanded) return { index: current, toggle: "expand" };
      return { index: current + 1 <= last && rows[current + 1].depth > row.depth ? current + 1 : current };
    case "ArrowLeft": {
      if (row.isFolder && row.expanded) return { index: current, toggle: "collapse" };
      const parent = parentIndex(rows, current);
      return { index: parent >= 0 ? parent : current };
    }
    default:
      return null;
  }
}

/** Next row whose name starts with `prefix` (case-insensitive), wrapping around. A one-character
 * prefix starts after the current row (so repeating a letter cycles); longer ones may stay on it. */
export function typeaheadMatch(rows: NavRow[], from: number, prefix: string): number {
  if (!prefix || rows.length === 0) return -1;
  const needle = prefix.toLowerCase();
  const start = prefix.length === 1 ? from + 1 : from;
  for (let n = 0; n < rows.length; n++) {
    const i = (((start + n) % rows.length) + rows.length) % rows.length;
    if (rows[i].name.toLowerCase().startsWith(needle)) return i;
  }
  return -1;
}

/** Folder paths (as in TreeFolder.path) that must be expanded for `docName` to be visible. */
export function ancestorFolderPaths(docName: string): string[] {
  const folders = splitSegments(docName).slice(0, -1);
  return folders.map((_, i) => folders.slice(0, i + 1).join("."));
}

/** The scrollTop that brings row `index` fully into view (unchanged if it already is). */
export function scrollTopToReveal(
  scrollTop: number,
  viewportHeight: number,
  index: number,
  rowHeight: number,
): number {
  const top = index * rowHeight;
  const bottom = top + rowHeight;
  if (top < scrollTop) return top;
  if (bottom > scrollTop + viewportHeight) return Math.max(0, bottom - viewportHeight);
  return scrollTop;
}
