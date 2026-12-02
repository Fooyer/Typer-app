import { describe, expect, it } from "vitest";
import type { Command } from "./registry";
import { groupShortcuts } from "./shortcuts";

const cmd = (id: string, category: string, shortcut?: string, hidden?: boolean): Command => ({
  id,
  title: id.toUpperCase(),
  category,
  shortcut,
  hidden,
  run: () => {},
});

describe("groupShortcuts", () => {
  it("keeps only visible commands with a shortcut, grouped by category in first-seen order", () => {
    const groups = groupShortcuts([
      cmd("a", "Arquivo", "Ctrl+O"),
      cmd("b", "Ver", "Ctrl+B"),
      cmd("c", "Arquivo", "Ctrl+S"),
      cmd("d", "Arquivo"),
      cmd("e", "Ver", "F1", true),
    ]);
    expect(groups).toEqual([
      {
        category: "Arquivo",
        items: [
          { id: "a", title: "A", shortcut: "Ctrl+O" },
          { id: "c", title: "C", shortcut: "Ctrl+S" },
        ],
      },
      { category: "Ver", items: [{ id: "b", title: "B", shortcut: "Ctrl+B" }] },
    ]);
  });

  it("returns an empty list when nothing has a shortcut", () => {
    expect(groupShortcuts([cmd("a", "Arquivo")])).toEqual([]);
  });
});
