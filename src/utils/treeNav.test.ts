import { describe, expect, it } from "vitest";
import {
  ancestorFolderPaths,
  nextIndexForKey,
  parentIndex,
  scrollTopToReveal,
  typeaheadMatch,
  type NavRow,
} from "./treeNav";

const file = (name: string, depth: number): NavRow => ({ name, depth, isFolder: false, expanded: false });
const folder = (name: string, depth: number, expanded: boolean): NavRow => ({
  name,
  depth,
  isFolder: true,
  expanded,
});

// A (open) > [B (closed), c.cls], d.mac
const rows: NavRow[] = [folder("A", 0, true), folder("B", 1, false), file("c.cls", 1), file("d.mac", 0)];

describe("parentIndex", () => {
  it("finds the closest previous row with a smaller depth", () => {
    expect(parentIndex(rows, 2)).toBe(0);
    expect(parentIndex(rows, 1)).toBe(0);
  });
  it("returns -1 for top-level rows", () => {
    expect(parentIndex(rows, 0)).toBe(-1);
    expect(parentIndex(rows, 3)).toBe(-1);
  });
});

describe("nextIndexForKey", () => {
  it("moves up and down, clamped", () => {
    expect(nextIndexForKey(rows, 1, "ArrowDown")).toEqual({ index: 2 });
    expect(nextIndexForKey(rows, 1, "ArrowUp")).toEqual({ index: 0 });
    expect(nextIndexForKey(rows, 3, "ArrowDown")).toEqual({ index: 3 });
    expect(nextIndexForKey(rows, 0, "ArrowUp")).toEqual({ index: 0 });
  });
  it("goes to first/last", () => {
    expect(nextIndexForKey(rows, 2, "Home")).toEqual({ index: 0 });
    expect(nextIndexForKey(rows, 0, "End")).toEqual({ index: 3 });
  });
  it("ArrowRight expands a closed folder, enters an open one, ignores files", () => {
    expect(nextIndexForKey(rows, 1, "ArrowRight")).toEqual({ index: 1, toggle: "expand" });
    expect(nextIndexForKey(rows, 0, "ArrowRight")).toEqual({ index: 1 });
    expect(nextIndexForKey(rows, 2, "ArrowRight")).toEqual({ index: 2 });
  });
  it("ArrowLeft collapses an open folder, otherwise goes to the parent", () => {
    expect(nextIndexForKey(rows, 0, "ArrowLeft")).toEqual({ index: 0, toggle: "collapse" });
    expect(nextIndexForKey(rows, 1, "ArrowLeft")).toEqual({ index: 0 });
    expect(nextIndexForKey(rows, 2, "ArrowLeft")).toEqual({ index: 0 });
    expect(nextIndexForKey(rows, 3, "ArrowLeft")).toEqual({ index: 3 });
  });
  it("returns null for other keys and empty lists", () => {
    expect(nextIndexForKey(rows, 0, "x")).toBeNull();
    expect(nextIndexForKey([], 0, "ArrowDown")).toBeNull();
  });
});

describe("typeaheadMatch", () => {
  const list = [file("Alpha.cls", 0), file("Beta.cls", 0), file("alps.mac", 0), file("Gamma.cls", 0)];
  it("single char starts after the current row and wraps", () => {
    expect(typeaheadMatch(list, 0, "a")).toBe(2);
    expect(typeaheadMatch(list, 2, "a")).toBe(0);
  });
  it("longer prefix may match the current row", () => {
    expect(typeaheadMatch(list, 0, "alp")).toBe(0);
    expect(typeaheadMatch(list, 1, "alps")).toBe(2);
  });
  it("is case-insensitive and returns -1 on no match", () => {
    expect(typeaheadMatch(list, 0, "GAM")).toBe(3);
    expect(typeaheadMatch(list, 0, "zzz")).toBe(-1);
    expect(typeaheadMatch(list, 0, "")).toBe(-1);
  });
});

describe("ancestorFolderPaths", () => {
  it("lists dot-joined folder paths for classes", () => {
    expect(ancestorFolderPaths("Demo.Utils.Helper.cls")).toEqual(["Demo", "Demo.Utils"]);
  });
  it("uses slash segments for CSP files, joined with dots like the tree", () => {
    expect(ancestorFolderPaths("csp/app/index.csp")).toEqual(["csp", "csp.app"]);
  });
  it("is empty for top-level documents", () => {
    expect(ancestorFolderPaths("Foo.cls")).toEqual([]);
    expect(ancestorFolderPaths("routine.mac")).toEqual([]);
  });
});

describe("scrollTopToReveal", () => {
  it("keeps scrollTop when the row is fully visible", () => {
    expect(scrollTopToReveal(0, 100, 2, 22)).toBe(0);
  });
  it("scrolls up to a row above the viewport", () => {
    expect(scrollTopToReveal(220, 100, 5, 22)).toBe(110);
  });
  it("scrolls down to a row below the viewport", () => {
    expect(scrollTopToReveal(0, 100, 10, 22)).toBe(10 * 22 + 22 - 100);
  });
});
