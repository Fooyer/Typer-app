import { describe, expect, it } from "vitest";
import { cycleTabId, moveItem, nextActiveAfterClose, tabIdsToClose } from "./tabOps";

const tabs = ["a", "b", "c", "d"].map((id) => ({ id }));

describe("tabIdsToClose", () => {
  it("others", () => expect(tabIdsToClose(tabs, "b", "others")).toEqual(["a", "c", "d"]));
  it("right", () => expect(tabIdsToClose(tabs, "b", "right")).toEqual(["c", "d"]));
  it("all", () => expect(tabIdsToClose(tabs, "b", "all")).toEqual(["a", "b", "c", "d"]));
  it("right of last is empty", () => expect(tabIdsToClose(tabs, "d", "right")).toEqual([]));
  it("unknown target: others/right empty, all still all", () => {
    expect(tabIdsToClose(tabs, "x", "others")).toEqual([]);
    expect(tabIdsToClose(tabs, "x", "right")).toEqual([]);
    expect(tabIdsToClose(tabs, "x", "all")).toEqual(["a", "b", "c", "d"]);
  });
});

describe("nextActiveAfterClose", () => {
  it("keeps active when it survives", () =>
    expect(nextActiveAfterClose(tabs, ["a", "c"], "b")).toBe("b"));
  it("picks nearest remaining to the right", () =>
    expect(nextActiveAfterClose(tabs, ["b", "c"], "b")).toBe("d"));
  it("falls back to the left", () =>
    expect(nextActiveAfterClose(tabs, ["c", "d"], "d")).toBe("b"));
  it("null when nothing remains", () =>
    expect(nextActiveAfterClose(tabs, ["a", "b", "c", "d"], "b")).toBeNull());
  it("null active stays null", () => expect(nextActiveAfterClose(tabs, ["a"], null)).toBeNull());
});

describe("cycleTabId", () => {
  it("next wraps", () => {
    expect(cycleTabId(tabs, "a", 1)).toBe("b");
    expect(cycleTabId(tabs, "d", 1)).toBe("a");
  });
  it("previous wraps", () => {
    expect(cycleTabId(tabs, "b", -1)).toBe("a");
    expect(cycleTabId(tabs, "a", -1)).toBe("d");
  });
  it("no active picks first, empty gives null", () => {
    expect(cycleTabId(tabs, null, 1)).toBe("a");
    expect(cycleTabId([], null, 1)).toBeNull();
  });
});

describe("moveItem", () => {
  it("moves forward and backward", () => {
    expect(moveItem([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4]);
    expect(moveItem([1, 2, 3, 4], 3, 1)).toEqual([1, 4, 2, 3]);
  });
  it("returns same content for no-op or out of range, without mutating", () => {
    const l = [1, 2, 3];
    expect(moveItem(l, 1, 1)).toEqual([1, 2, 3]);
    expect(moveItem(l, -1, 1)).toEqual([1, 2, 3]);
    expect(moveItem(l, 0, 5)).toEqual([1, 2, 3]);
    expect(l).toEqual([1, 2, 3]);
  });
});
