import type { MenuDef, MenuItem } from "../components/MenuBar";
import { eventToShortcut, normalizeShortcut, type KeyEventLike } from "../utils/keybinding";

export interface Command {
  id: string;
  title: string;
  category: string;
  shortcut?: string;
  /** Default true. false = shortcut is display-only (Monaco handles it). */
  global?: boolean;
  when?: () => boolean;
  checked?: () => boolean;
  run: () => void;
}

/** Command id, "-" separator, nested submenu, or a raw MenuItem (dynamic items). */
export type MenuLayoutEntry = string | { label: string; submenu: MenuLayoutEntry[] } | MenuItem;

export interface MenuLayout {
  label: string;
  items: MenuLayoutEntry[];
}

export function findCommandForEvent(commands: Command[], e: KeyEventLike): Command | undefined {
  const pressed = eventToShortcut(e);
  if (pressed === null) return undefined;
  return commands.find(
    (c) =>
      c.shortcut !== undefined &&
      c.global !== false &&
      normalizeShortcut(c.shortcut) === pressed &&
      (c.when ? c.when() : true),
  );
}

export function buildMenus(layout: MenuLayout[], commands: Command[]): MenuDef[] {
  const byId = new Map(commands.map((c) => [c.id, c]));

  const toItem = (entry: MenuLayoutEntry): MenuItem => {
    if (typeof entry === "string") {
      if (entry === "-") return { label: "", separator: true };
      const c = byId.get(entry);
      if (!c) throw new Error(`Unknown command id in menu layout: "${entry}"`);
      return {
        label: c.title,
        shortcut: c.shortcut,
        checked: c.checked?.(),
        disabled: c.when ? !c.when() : false,
        onSelect: c.run,
      };
    }
    if (entry.submenu) {
      return { ...entry, submenu: (entry.submenu as MenuLayoutEntry[]).map(toItem) };
    }
    return entry as MenuItem;
  };

  return layout.map((m) => ({ label: m.label, items: m.items.map(toItem) }));
}
