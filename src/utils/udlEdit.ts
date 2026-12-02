// Rewrites the declaration header of a UDL class member (see udlClass.ts). Only the lines
// `startLine..headerEndLine` are replaced; the doc comment and the body are never touched.
import { parseUdlClass, scanHeader, type UdlKeyword, type UdlMember } from "./udlClass";

export interface MemberChanges {
  /** New data/return type; `""` or `undefined` (with the key present) removes `As ...`. Absent key keeps it. */
  type?: string;
  /** Text inside the type's parentheses; absent keeps it unless the type changes. */
  typeParams?: string;
  /** Parameter default value; `undefined` with the key present removes it. Absent key keeps it. */
  value?: string;
  /** Replacement keyword list; absent keeps the current one. Empty list renders no `[ ]`. */
  keywords?: UdlKeyword[];
}

const ARGS_KINDS = new Set(["Method", "ClassMethod", "ClientMethod", "Query", "ForeignKey"]);

// --- keyword helpers (case-insensitive on names, values kept raw) ---

export function setKeyword(list: UdlKeyword[], name: string, value?: string): UdlKeyword[] {
  const lower = name.toLowerCase();
  const next: UdlKeyword = value === undefined ? { name } : { name, value };
  const index = list.findIndex((k) => k.name.toLowerCase() === lower);
  if (index === -1) return [...list, next];
  return list.map((k, i) => (i === index ? { name: k.name, ...(value === undefined ? {} : { value }) } : k));
}

export function removeKeyword(list: UdlKeyword[], name: string): UdlKeyword[] {
  const lower = name.toLowerCase();
  return list.filter((k) => k.name.toLowerCase() !== lower);
}

export function hasKeyword(list: UdlKeyword[], name: string): boolean {
  const lower = name.toLowerCase();
  return list.some((k) => k.name.toLowerCase() === lower);
}

export function toggleKeyword(list: UdlKeyword[], name: string, on?: boolean): UdlKeyword[] {
  const present = hasKeyword(list, name);
  const want = on ?? !present;
  if (want === present) return list;
  return want ? [...list, { name }] : removeKeyword(list, name);
}

export function renderKeywords(list: UdlKeyword[]): string {
  if (list.length === 0) return "";
  return `[ ${list.map((k) => (k.value !== undefined ? `${k.name} = ${k.value}` : k.name)).join(", ")} ]`;
}

/** Canonical single-line declaration (no indent, no `;` / `{`). */
export function renderMemberHeader(member: UdlMember, changes: MemberChanges): string {
  const type = "type" in changes ? changes.type || undefined : member.type;
  // Type parameters belong to the old type: drop them when the type changes (unless given).
  const typeChanged = "type" in changes && (changes.type || undefined) !== member.type;
  const typeParams = "typeParams" in changes ? changes.typeParams : typeChanged ? undefined : member.typeParams;
  const value = "value" in changes ? changes.value : member.value;
  const keywords = changes.keywords ?? member.keywords;

  let out = `${member.kind} ${member.name}`;
  if (ARGS_KINDS.has(member.kind) && member.args !== undefined) out += `(${member.args})`;
  if (member.kind === "Index") {
    if (member.on !== undefined) out += ` On ${member.on}`;
  } else if (member.kind === "ForeignKey") {
    if (member.references !== undefined) out += ` References ${member.references}`;
  } else if (type) {
    out += ` As ${type}`;
    if (typeParams !== undefined) out += `(${typeParams})`;
  }
  const kw = renderKeywords(keywords);
  if (kw) out += ` ${kw}`;
  if (member.kind === "Parameter" && value !== undefined) out += ` = ${value}`;
  return out;
}

export interface MemberEdit {
  startLine: number;
  endLine: number;
  /** Replacement for the lines `startLine..endLine`; may contain `\n` (own-line `{` opener). */
  text: string;
}

/** Computes the line replacement, or null when `member` no longer matches `text`. */
export function computeMemberEdit(text: string, member: UdlMember, changes: MemberChanges): MemberEdit | null {
  const parts = text.split(/(\r\n|\n)/);
  const lines = parts.filter((_, i) => i % 2 === 0);
  const startIdx = member.startLine - 1;
  if (startIdx < 0 || startIdx >= lines.length) return null;

  const fresh = parseUdlClass(text).members.find(
    (m) => m.startLine === member.startLine && m.kind === member.kind && m.name === member.name,
  );
  if (!fresh || fresh.headerEndLine !== member.headerEndLine) return null;

  const scan = scanHeader(lines, startIdx, 0, fresh.hasBody);
  if (scan.terminator === null || scan.endLine !== fresh.headerEndLine - 1) return null;

  const indent = /^\s*/.exec(lines[startIdx])![0];
  const lastLine = lines[scan.endLine];
  const prefix = lastLine.slice(0, scan.endCol);
  const tail = lastLine.slice(scan.endCol);
  const eol = parts[2 * startIdx + 1] ?? parts.find((_, i) => i % 2 === 1) ?? "\n";
  const header = renderMemberHeader(member, changes);

  let replacement: string;
  if (scan.terminator === "{" && scan.endLine > startIdx && prefix.trim() === "") {
    replacement = `${indent}${header}${eol}${prefix}${tail}`;
  } else if (scan.terminator === "{") {
    replacement = `${indent}${header} ${tail}`;
  } else {
    replacement = `${indent}${header}${tail}`;
  }
  return { startLine: member.startLine, endLine: member.headerEndLine, text: replacement };
}

/** Returns the full new text, or null when `member` no longer matches `text`. */
export function applyMemberEdit(text: string, member: UdlMember, changes: MemberChanges): string | null {
  const edit = computeMemberEdit(text, member, changes);
  if (!edit) return null;
  const parts = text.split(/(\r\n|\n)/);
  const eol = parts.find((_, i) => i % 2 === 1) ?? "\n";
  const replacement = edit.text.replace(/\r?\n/g, (m) => (m ? eol : m));
  const startIdx = edit.startLine - 1;
  const endIdx = edit.endLine - 1;
  return [...parts.slice(0, 2 * startIdx), replacement, ...parts.slice(2 * endIdx + 1)].join("");
}
