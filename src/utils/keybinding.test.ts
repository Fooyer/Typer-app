import { describe, expect, it } from "vitest";
import { eventToShortcut, matchesShortcut, normalizeShortcut } from "./keybinding";

const ev = (
  key: string,
  mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>> = {},
) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("normalizeShortcut", () => {
  it("capitalizes and orders modifiers", () => {
    expect(normalizeShortcut("ctrl+shift+p")).toBe("Ctrl+Shift+P");
    expect(normalizeShortcut("shift+alt+ctrl+k")).toBe("Ctrl+Alt+Shift+K");
  });
  it("maps cmd/meta to Ctrl", () => {
    expect(normalizeShortcut("cmd+w")).toBe("Ctrl+W");
    expect(normalizeShortcut("Meta+W")).toBe("Ctrl+W");
  });
  it("normalizes named keys", () => {
    expect(normalizeShortcut("ctrl+tab")).toBe("Ctrl+Tab");
    expect(normalizeShortcut("shift+tab")).toBe("Shift+Tab");
    expect(normalizeShortcut("f5")).toBe("F5");
    expect(normalizeShortcut("ctrl+arrowleft")).toBe("Ctrl+ArrowLeft");
    expect(normalizeShortcut("esc")).toBe("Escape");
    expect(normalizeShortcut("home")).toBe("Home");
  });
  it("is idempotent", () => {
    expect(normalizeShortcut("Ctrl+Alt+Shift+F12")).toBe("Ctrl+Alt+Shift+F12");
  });
});

describe("eventToShortcut", () => {
  it("builds from event", () => {
    expect(eventToShortcut(ev("p", { ctrlKey: true, shiftKey: true }))).toBe("Ctrl+Shift+P");
    expect(eventToShortcut(ev("P", { ctrlKey: true, shiftKey: true }))).toBe("Ctrl+Shift+P");
  });
  it("Meta counts as Ctrl", () => {
    expect(eventToShortcut(ev("w", { metaKey: true }))).toBe("Ctrl+W");
    expect(eventToShortcut(ev("w", { metaKey: true, ctrlKey: true }))).toBe("Ctrl+W");
  });
  it("Shift+Tab, function and arrow keys", () => {
    expect(eventToShortcut(ev("Tab", { shiftKey: true }))).toBe("Shift+Tab");
    expect(eventToShortcut(ev("F2"))).toBe("F2");
    expect(eventToShortcut(ev("ArrowDown", { altKey: true }))).toBe("Alt+ArrowDown");
  });
  it("returns null for modifier-only keys", () => {
    for (const k of ["Control", "Shift", "Alt", "Meta"]) {
      expect(eventToShortcut(ev(k, { ctrlKey: true }))).toBeNull();
    }
  });
});

describe("matchesShortcut", () => {
  it("matches regardless of case and Meta/Ctrl", () => {
    expect(matchesShortcut(ev("w", { metaKey: true }), "ctrl+w")).toBe(true);
    expect(matchesShortcut(ev("P", { ctrlKey: true, shiftKey: true }), "Ctrl+Shift+P")).toBe(true);
  });
  it("rejects different modifiers or keys", () => {
    expect(matchesShortcut(ev("p", { ctrlKey: true }), "Ctrl+Shift+P")).toBe(false);
    expect(matchesShortcut(ev("q", { ctrlKey: true }), "Ctrl+W")).toBe(false);
    expect(matchesShortcut(ev("Shift", { shiftKey: true }), "Shift+Tab")).toBe(false);
  });
});

describe("tab and quick-open aliases", () => {
  const ev = (key: string, ctrlKey = true) => ({ key, ctrlKey, metaKey: false, altKey: false, shiftKey: false });
  it("matches Ctrl+PageDown / Ctrl+PageUp / Ctrl+F4 / Ctrl+P", () => {
    expect(matchesShortcut(ev("PageDown"), "Ctrl+PageDown")).toBe(true);
    expect(matchesShortcut(ev("PageUp"), "Ctrl+PageUp")).toBe(true);
    expect(matchesShortcut(ev("F4"), "Ctrl+F4")).toBe(true);
    expect(matchesShortcut(ev("p"), "Ctrl+P")).toBe(true);
  });
});
