import { describe, expect, it } from "vitest";
import { findByFirstLetter, firstEnabled, lastEnabled, nextEnabledIndex, type NavItem } from "./menuNav";

const items: NavItem[] = [
  { label: "Novo arquivo" },
  { label: "Abrir", disabled: true },
  { label: "", separator: true },
  { label: "Área de trabalho" },
  { label: "Salvar" },
  { label: "Sair", disabled: true },
];

describe("nextEnabledIndex", () => {
  it("skips separators and disabled items going down", () => {
    expect(nextEnabledIndex(items, 0, 1)).toBe(3);
    expect(nextEnabledIndex(items, 3, 1)).toBe(4);
  });

  it("wraps around in both directions", () => {
    expect(nextEnabledIndex(items, 4, 1)).toBe(0);
    expect(nextEnabledIndex(items, 0, -1)).toBe(4);
    expect(nextEnabledIndex(items, 3, -1)).toBe(0);
  });

  it("starts from the edges when nothing is focused", () => {
    expect(nextEnabledIndex(items, -1, 1)).toBe(0);
    expect(nextEnabledIndex(items, -1, -1)).toBe(4);
  });

  it("returns the same index when it is the only enabled item", () => {
    expect(nextEnabledIndex([{ label: "a" }, { label: "b", disabled: true }], 0, 1)).toBe(0);
  });

  it("returns -1 when no item is enabled or the list is empty", () => {
    expect(nextEnabledIndex([{ label: "a", disabled: true }, { label: "", separator: true }], 0, 1)).toBe(-1);
    expect(nextEnabledIndex([], -1, 1)).toBe(-1);
  });
});

describe("firstEnabled / lastEnabled", () => {
  it("finds the edges ignoring separators and disabled items", () => {
    expect(firstEnabled(items)).toBe(0);
    expect(lastEnabled(items)).toBe(4);
    expect(firstEnabled([{ label: "", separator: true }, { label: "x" }])).toBe(1);
  });

  it("returns -1 when nothing is enabled", () => {
    expect(firstEnabled([{ label: "a", disabled: true }])).toBe(-1);
    expect(lastEnabled([])).toBe(-1);
  });
});

describe("findByFirstLetter", () => {
  it("matches case-insensitively", () => {
    expect(findByFirstLetter(items, "s", -1)).toBe(4);
    expect(findByFirstLetter(items, "N", -1)).toBe(0);
  });

  it("ignores accents on both sides", () => {
    expect(findByFirstLetter(items, "a", 0)).toBe(3);
    expect(findByFirstLetter(items, "á", 0)).toBe(3);
  });

  it("starts after the current index and wraps", () => {
    const list: NavItem[] = [{ label: "Salvar" }, { label: "Sobre" }, { label: "Novo" }];
    expect(findByFirstLetter(list, "s", 0)).toBe(1);
    expect(findByFirstLetter(list, "s", 1)).toBe(0);
  });

  it("skips disabled items and returns -1 without a match", () => {
    expect(findByFirstLetter(items, "o", -1)).toBe(-1);
    expect(findByFirstLetter(items, "z", -1)).toBe(-1);
  });
});
