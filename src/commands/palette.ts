import { fuzzyFilter } from "../utils/fuzzy";
import type { Command } from "./registry";

export interface PaletteItem {
  command: Command;
  /** Indices into paletteText(command). */
  matches: number[];
}

/** The exact string the palette renders (and fuzzy-matches against) for a command. */
export function paletteText(c: Command): string {
  return `${c.category}: ${c.title}`;
}

export function rankPaletteItems(commands: Command[], query: string, recentIds: string[]): PaletteItem[] {
  const available = commands.filter((c) => !c.hidden && (c.when ? c.when() : true));
  const q = query.trim();
  if (!q) {
    const byId = new Map(available.map((c) => [c.id, c]));
    const recent: Command[] = [];
    for (const id of recentIds) {
      const c = byId.get(id);
      if (c && !recent.includes(c)) recent.push(c);
    }
    const rest = available.filter((c) => !recent.includes(c));
    return [...recent, ...rest].map((command) => ({ command, matches: [] }));
  }
  return fuzzyFilter(available, q, paletteText).map((r) => ({ command: r.item, matches: r.matches }));
}
