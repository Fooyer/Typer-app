import type { CursorInfo } from "./statusBar";

/**
 * Cursor position kept outside React state: it changes on every arrow key, and holding it in App
 * would re-render the whole workbench. Only the status bar subscribes (useSyncExternalStore).
 */
export interface CursorStore {
  get: () => CursorInfo | null;
  set: (next: CursorInfo | null) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createCursorStore(): CursorStore {
  let current: CursorInfo | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (next) => {
      if (
        current === next ||
        (current &&
          next &&
          current.line === next.line &&
          current.column === next.column &&
          current.selectionLength === next.selectionLength)
      ) {
        return;
      }
      current = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const cursorStore = createCursorStore();
