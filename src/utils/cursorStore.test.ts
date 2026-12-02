import { describe, expect, it, vi } from "vitest";
import { createCursorStore } from "./cursorStore";

describe("createCursorStore", () => {
  it("starts empty and notifies subscribers on change", () => {
    const store = createCursorStore();
    expect(store.get()).toBeNull();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.set({ line: 3, column: 7, selectionLength: 0 });
    expect(store.get()).toEqual({ line: 3, column: 7, selectionLength: 0 });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    store.set(null);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("skips notifications when the position is unchanged", () => {
    const store = createCursorStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.set({ line: 1, column: 1, selectionLength: 0 });
    store.set({ line: 1, column: 1, selectionLength: 0 });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
