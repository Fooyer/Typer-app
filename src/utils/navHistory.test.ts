import { describe, expect, it } from "vitest";
import {
  back,
  canBack,
  canForward,
  currentLocation,
  emptyHistory,
  forward,
  push,
  removeDocument,
  type NavLocation,
} from "./navHistory";

const loc = (docName: string, line?: number, namespace = "USER"): NavLocation => ({
  connectionId: "c1",
  namespace,
  docName,
  line,
});

describe("navHistory", () => {
  it("starts empty", () => {
    const h = emptyHistory();
    expect(canBack(h)).toBe(false);
    expect(canForward(h)).toBe(false);
    expect(currentLocation(h)).toBeNull();
  });

  it("push then back and forward walk the entries", () => {
    let h = push(push(push(emptyHistory(), loc("A.cls")), loc("B.cls")), loc("C.cls"));
    expect(currentLocation(h)).toEqual(loc("C.cls"));
    h = back(h);
    expect(currentLocation(h)).toEqual(loc("B.cls"));
    expect(canForward(h)).toBe(true);
    h = back(h);
    expect(canBack(h)).toBe(false);
    h = forward(forward(h));
    expect(currentLocation(h)).toEqual(loc("C.cls"));
    expect(canForward(h)).toBe(false);
  });

  it("back/forward at the edges are no-ops", () => {
    const h = push(emptyHistory(), loc("A.cls"));
    expect(back(h)).toBe(h);
    expect(forward(h)).toBe(h);
  });

  it("push truncates the forward stack", () => {
    let h = push(push(push(emptyHistory(), loc("A.cls")), loc("B.cls")), loc("C.cls"));
    h = back(back(h));
    h = push(h, loc("D.cls"));
    expect(h.entries.map((e) => e.docName)).toEqual(["A.cls", "D.cls"]);
    expect(canForward(h)).toBe(false);
  });

  it("dedupes consecutive identical entries and is immutable", () => {
    const h1 = push(emptyHistory(), loc("A.cls", 3));
    const h2 = push(h1, loc("A.cls", 3));
    expect(h2.entries).toHaveLength(1);
    expect(h1.entries).toHaveLength(1);
    expect(push(h1, loc("A.cls", 3, "OTHER")).entries).toHaveLength(2);
  });

  it("same document without a line is a duplicate; a line refines the current entry", () => {
    let h = push(emptyHistory(), loc("A.cls"));
    h = push(h, loc("A.cls", 10));
    expect(h.entries).toEqual([loc("A.cls", 10)]);
    h = push(h, loc("A.cls"));
    expect(h.entries).toEqual([loc("A.cls", 10)]);
    h = push(h, loc("A.cls", 20));
    expect(h.entries).toHaveLength(2);
  });

  it("caps the size, dropping the oldest", () => {
    let h = emptyHistory();
    for (let i = 0; i < 10; i++) h = push(h, loc(`D${i}.cls`), 5);
    expect(h.entries.map((e) => e.docName)).toEqual(["D5.cls", "D6.cls", "D7.cls", "D8.cls", "D9.cls"]);
    expect(h.index).toBe(4);
  });

  it("removeDocument drops matching entries and keeps the index on the same entry", () => {
    let h = push(push(push(emptyHistory(), loc("A.cls")), loc("B.cls")), loc("C.cls"));
    h = back(h); // at B
    h = removeDocument(h, "c1", "USER", "A.cls");
    expect(h.entries.map((e) => e.docName)).toEqual(["B.cls", "C.cls"]);
    expect(currentLocation(h)).toEqual(loc("B.cls"));
    h = removeDocument(h, "c1", "USER", "B.cls");
    expect(h.entries.map((e) => e.docName)).toEqual(["C.cls"]);
    expect(h.index).toBe(0);
    expect(removeDocument(emptyHistory(), "c1", "USER", "X").index).toBe(-1);
  });
});
