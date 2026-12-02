// Pure model of the Studio-style Class Inspector sidebar: which rows the grid shows for a
// (category, member) pair, the "(Resumo)" listing, and which values changed since the last save.
import { parseUdlClass, type UdlClassInfo, type UdlKeyword, type UdlMember } from "./udlClass";
import { categoryForKind, keywordRows, type KeywordCategory, type KeywordRow } from "./classKeywords";
import { parseStorageMember, type StorageModel } from "./udlStorage";

export const DATA_NODES_ROW = "Data Nodes";
export const SQL_MAP_ROW = "SQL Storage Map";

export interface InspectorRow extends KeywordRow {
  /** Complex rows edited through a dialog instead of inline. */
  special?: "dataNodes" | "sqlMap";
  /** Comparison signature when `value` is only a summary. */
  sig?: string;
}

export interface SummaryItem {
  key: string;
  name: string;
  type: string;
}

export const memberKey = (m: UdlMember) => `${m.kind}:${m.name}`;

const byName = (a: KeywordRow, b: KeywordRow) => a.name.toLowerCase().localeCompare(b.name.toLowerCase());

export function hasSqlMap(model: StorageModel): boolean {
  return (
    model.raw.some((r) => /^<SQLMap[\s>/]/.test(r)) ||
    /^%(CacheSQLStorage|Library\.CacheSQLStorage|Storage\.SQL)$/i.test(model.fields.Type ?? "")
  );
}

export function sqlMapBlocks(model: StorageModel): { index: number; xml: string }[] {
  const out: { index: number; xml: string }[] = [];
  model.raw.forEach((xml, index) => {
    if (/^<SQLMap[\s>/]/.test(xml)) out.push({ index, xml });
  });
  return out;
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? `1 ${one}` : `${n} ${many}`;
}

function storageRows(model: StorageModel): InspectorRow[] {
  const kws: UdlKeyword[] = Object.entries(model.fields)
    .filter(([, v]) => v !== "")
    .map(([name, value]) => ({ name, value }));
  const rows: InspectorRow[] = keywordRows("Storage", kws).sort(byName);
  const dataSig = JSON.stringify(model.data.map((d) => [d.name, d.attribute, d.structure, d.subscript, d.values]));
  rows.push({
    name: DATA_NODES_ROW,
    value: model.data.length === 0 ? "Nenhum" : plural(model.data.length, "nó", "nós"),
    present: model.data.length > 0,
    known: true,
    type: "string",
    description: "Nós <Data> do mapeamento de armazenamento: cada nó guarda propriedades em um subscrito do global.",
    special: "dataNodes",
    sig: dataSig,
  });
  if (hasSqlMap(model)) {
    const maps = sqlMapBlocks(model);
    rows.push({
      name: SQL_MAP_ROW,
      value: maps.length === 0 ? "Nenhum" : plural(maps.length, "mapa", "mapas"),
      present: maps.length > 0,
      known: true,
      type: "string",
      description: "Mapas SQL (<SQLMap>) do armazenamento SQL: definem como as linhas são lidas dos globais.",
      special: "sqlMap",
      sig: maps.map((m) => m.xml).join("\n"),
    });
  }
  return rows;
}

/** Grid rows for the class (member undefined) or one member of `category`. */
export function inspectorRows(
  text: string,
  info: UdlClassInfo,
  category: KeywordCategory,
  member: UdlMember | undefined,
): InspectorRow[] {
  if (category === "Class") return keywordRows("Class", info.keywords).sort(byName);
  if (!member) return [];
  if (category === "Storage") {
    const model = parseStorageMember(text, member);
    return model ? storageRows(model) : keywordRows("Storage", []).sort(byName);
  }
  return keywordRows(category, member.keywords).sort(byName);
}

/** "(Resumo)" listing: every member of the category with its type. */
export function memberSummary(info: UdlClassInfo, category: KeywordCategory): SummaryItem[] {
  return info.members
    .filter((m) => categoryForKind(m.kind) === category)
    .map((m) => ({ key: memberKey(m), name: m.name, type: m.type ?? m.kind }));
}

/**
 * Names of the rows whose value differs from the saved text. `key` is `kind:name` of the member
 * (null for the class). A member that does not exist in the saved text counts as all-modified.
 */
export function modifiedRowNames(
  text: string,
  savedText: string,
  category: KeywordCategory,
  key: string | null,
): Set<string> {
  const changed = new Set<string>();
  if (text === savedText) return changed;
  const info = parseUdlClass(text);
  const savedInfo = parseUdlClass(savedText);
  const find = (i: UdlClassInfo) => (key ? i.members.find((m) => memberKey(m) === key) : undefined);
  const member = find(info);
  if (category !== "Class" && !member) return changed;
  const rows = inspectorRows(text, info, category, member);
  const savedMember = find(savedInfo);
  if (category !== "Class" && !savedMember) {
    for (const r of rows) if (r.present) changed.add(r.name);
    return changed;
  }
  const saved = new Map(inspectorRows(savedText, savedInfo, category, savedMember).map((r) => [r.name, r]));
  for (const r of rows) {
    const s = saved.get(r.name);
    if (!s || (s.sig ?? s.value) !== (r.sig ?? r.value) || s.present !== r.present) changed.add(r.name);
  }
  return changed;
}
