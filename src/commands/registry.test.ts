import { describe, expect, it, vi } from "vitest";
import { buildMenus, findCommandForEvent, isShortcutClaimed, type Command, type MenuLayout } from "./registry";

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

const cmd = (id: string, extra: Partial<Command> = {}): Command => ({
  id,
  title: id.toUpperCase(),
  category: "Test",
  run: () => {},
  ...extra,
});

describe("findCommandForEvent", () => {
  it("finds by shortcut", () => {
    const cmds = [cmd("a", { shortcut: "Ctrl+A" }), cmd("p", { shortcut: "Ctrl+Shift+P" })];
    expect(findCommandForEvent(cmds, ev("P", { ctrlKey: true, shiftKey: true }))?.id).toBe("p");
    expect(findCommandForEvent(cmds, ev("a", { metaKey: true }))?.id).toBe("a");
  });
  it("returns undefined without match or shortcut", () => {
    expect(findCommandForEvent([cmd("a")], ev("a", { ctrlKey: true }))).toBeUndefined();
  });
  it("skips global:false", () => {
    const cmds = [cmd("f", { shortcut: "Ctrl+F", global: false })];
    expect(findCommandForEvent(cmds, ev("f", { ctrlKey: true }))).toBeUndefined();
  });
  it("skips when() false and falls through to the next", () => {
    const cmds = [
      cmd("x", { shortcut: "Ctrl+W", when: () => false }),
      cmd("y", { shortcut: "Ctrl+W", when: () => true }),
    ];
    expect(findCommandForEvent(cmds, ev("w", { ctrlKey: true }))?.id).toBe("y");
  });
});

describe("isShortcutClaimed", () => {
  it("claims a shortcut even when its command is disabled", () => {
    const cmds = [cmd("s", { shortcut: "Ctrl+S", when: () => false })];
    expect(isShortcutClaimed(cmds, ev("s", { ctrlKey: true }))).toBe(true);
  });
  it("does not claim display-only or unknown shortcuts", () => {
    const cmds = [cmd("f", { shortcut: "Ctrl+F", global: false })];
    expect(isShortcutClaimed(cmds, ev("f", { ctrlKey: true }))).toBe(false);
    expect(isShortcutClaimed(cmds, ev("q", { ctrlKey: true }))).toBe(false);
  });
});

describe("buildMenus", () => {
  it("maps command fields to menu items", () => {
    const run = vi.fn();
    const cmds = [
      cmd("open", { title: "Open", shortcut: "Ctrl+O", run }),
      cmd("wrap", { title: "Wrap", checked: () => true }),
      cmd("save", { title: "Save", when: () => false }),
    ];
    const layout: MenuLayout[] = [{ label: "File", items: ["open", "wrap", "save"] }];
    const [menu] = buildMenus(layout, cmds);
    expect(menu.label).toBe("File");
    expect(menu.items[0]).toMatchObject({ label: "Open", shortcut: "Ctrl+O", disabled: false });
    menu.items[0].onSelect?.();
    expect(run).toHaveBeenCalledTimes(1);
    expect(menu.items[1].checked).toBe(true);
    expect(menu.items[2].disabled).toBe(true);
  });
  it("emits separators", () => {
    const [menu] = buildMenus([{ label: "M", items: ["a", "-", "b"] }], [cmd("a"), cmd("b")]);
    expect(menu.items[1]).toEqual({ label: "", separator: true });
  });
  it("builds submenus recursively and passes raw items through", () => {
    const raw = { label: "Dynamic", onSelect: () => {} };
    const [menu] = buildMenus(
      [{ label: "M", items: [{ label: "Sub", submenu: ["a", "-", raw] }] }],
      [cmd("a", { title: "Alpha" })],
    );
    const sub = menu.items[0];
    expect(sub.label).toBe("Sub");
    expect(sub.submenu?.map((i) => i.label)).toEqual(["Alpha", "", "Dynamic"]);
    expect(sub.submenu?.[2]).toBe(raw);
  });
  it("throws naming an unknown id", () => {
    expect(() => buildMenus([{ label: "M", items: ["nope"] }], [cmd("a")])).toThrow(/nope/);
  });
});
