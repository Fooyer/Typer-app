import { describe, expect, it } from "vitest";
import type { Command } from "./registry";
import { paletteText, rankPaletteItems } from "./palette";

const cmd = (id: string, title: string, extra: Partial<Command> = {}): Command => ({
  id,
  title,
  category: "Ver",
  run: () => {},
  ...extra,
});

const cmds = [
  cmd("a", "Alpha"),
  cmd("b", "Beta"),
  cmd("c", "Gamma", { when: () => false }),
  cmd("d", "Delta"),
  cmd("h", "Hidden", { hidden: true }),
];

describe("rankPaletteItems", () => {
  it("empty query: recents first in recency order, then registry order; drops disabled/hidden", () => {
    const r = rankPaletteItems(cmds, "", ["d", "c", "zzz", "a"]);
    expect(r.map((x) => x.command.id)).toEqual(["d", "a", "b"]);
    expect(r[0].matches).toEqual([]);
  });

  it("query: fuzzy filters and highlight indices map to paletteText", () => {
    const r = rankPaletteItems(cmds, "delta", []);
    expect(r.map((x) => x.command.id)).toEqual(["d"]);
    const text = paletteText(r[0].command);
    expect(r[0].matches.map((i) => text[i]).join("").toLowerCase()).toBe("delta");
  });

  it("query excludes non-matching, disabled and hidden", () => {
    expect(rankPaletteItems(cmds, "hidden", [])).toEqual([]);
    expect(rankPaletteItems(cmds, "gamma", [])).toEqual([]);
  });
});
