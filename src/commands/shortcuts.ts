import type { Command } from "./registry";

export interface ShortcutGroup {
  category: string;
  items: { id: string; title: string; shortcut: string }[];
}

/** Visible commands that have a shortcut, grouped by category (first-seen order). */
export function groupShortcuts(commands: Command[]): ShortcutGroup[] {
  const groups = new Map<string, ShortcutGroup>();
  for (const c of commands) {
    if (c.hidden || !c.shortcut) continue;
    let group = groups.get(c.category);
    if (!group) {
      group = { category: c.category, items: [] };
      groups.set(c.category, group);
    }
    group.items.push({ id: c.id, title: c.title, shortcut: c.shortcut });
  }
  return [...groups.values()];
}
