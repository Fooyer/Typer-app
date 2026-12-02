import { describe, expect, it } from "vitest";
import { fuzzyFilter, fuzzyScore } from "./fuzzy";

const score = (q: string, t: string) => fuzzyScore(q, t)?.score ?? -Infinity;

describe("fuzzyScore", () => {
  it("empty query matches with score 0", () => {
    expect(fuzzyScore("", "anything")).toEqual({ score: 0, matches: [] });
  });
  it("returns null when no subsequence", () => {
    expect(fuzzyScore("xyz", "Open File")).toBeNull();
    expect(fuzzyScore("ba", "ab")).toBeNull();
  });
  it("is case-insensitive", () => {
    expect(fuzzyScore("OPEN", "open file")?.matches).toEqual([0, 1, 2, 3]);
  });
  it("is accent-insensitive in both directions", () => {
    expect(fuzzyScore("acao", "Ação")?.matches).toEqual([0, 1, 2, 3]);
    expect(fuzzyScore("ação", "acao")).not.toBeNull();
  });
  it("matches index into the original text", () => {
    expect(fuzzyScore("of", "Open File")?.matches).toEqual([0, 5]);
  });
  it("word start beats mid-word", () => {
    expect(score("f", "Open File")).toBeGreaterThan(score("f", "Offset"));
    expect(score("f", "a.file")).toBeGreaterThan(score("f", "afile"));
    expect(score("b", "fooBar")).toBeGreaterThan(score("b", "foobar"));
  });
  it("consecutive beats scattered", () => {
    expect(score("abc", "abcxxx")).toBeGreaterThan(score("abc", "axbxcx"));
    expect(score("fil", "xfilx")).toBeGreaterThan(score("fil", "xfxixl"));
  });
});

describe("fuzzyFilter", () => {
  const items = ["Disavow", "Zoom", "Save"];
  it("drops non-matches and sorts by score desc", () => {
    const r = fuzzyFilter(items, "sa", (s) => s);
    expect(r.map((x) => x.item)).not.toContain("Zoom");
    expect(r[0].item).toBe("Save");
  });
  it("is stable for ties", () => {
    const r = fuzzyFilter(["b1", "a1", "c1"], "1", (s) => s);
    expect(r.map((x) => x.item)).toEqual(["b1", "a1", "c1"]);
  });
  it("empty query returns all in order", () => {
    expect(fuzzyFilter(items, "", (s) => s).map((x) => x.item)).toEqual(items);
  });
});
