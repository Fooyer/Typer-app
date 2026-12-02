// Tolerant parser for InterSystems ObjectScript class UDL text (.cls). It never throws: whatever
// could be parsed is returned and the rest is reported in `errors`.
//
// Line numbers are 1-based. Every member carries the line ranges a later step needs to rewrite it:
//   docStartLine?  first `///` line of the leading doc comment
//   startLine      first line of the declaration (the `Property Foo ...` line)
//   headerEndLine  last line of the declaration header, i.e. the line holding the terminating
//                  `;` (statement members) or the opening `{` (members with a body)
//   endLine        last line of the whole member (`;` line, or the closing `}` of the body)
// So `startLine..headerEndLine` is the text to replace when editing keywords/types, and the body
// (if any) is `bodyStartLine..endLine` and stays untouched.
//
// Body end rule (Method/ClassMethod/ClientMethod/Query/Trigger/XData/Storage): UDL formats the
// closing brace of a body at column 0 and everything inside is indented or foreign content
// (XML, JSON, SQL). The PRIMARY rule is therefore "the first line after the opening `{` that is
// exactly `}` at column 0" — immune to braces in strings/comments/XML. Only when no such line
// exists (an indented or hand-mangled class) does the FALLBACK run: brace counting that ignores
// braces inside "..." strings (with "" escape), `//`, `;`, `#;` line comments and block comments.
// The column-0 rule is skipped when the declaration itself is indented (indented class).
// A body whose `{` closes on the same line (`Method M() { Quit 1 }`) is detected first.

export type UdlMemberKind =
  | "Parameter"
  | "Property"
  | "Relationship"
  | "Method"
  | "ClassMethod"
  | "ClientMethod"
  | "Index"
  | "ForeignKey"
  | "Query"
  | "Trigger"
  | "XData"
  | "Storage"
  | "Projection";

export interface UdlKeyword {
  name: string;
  /** Raw value text, quotes/braces kept (`"a,b"`, `{code}`, `(A, B)`); absent for flag keywords. */
  value?: string;
}

export interface UdlMember {
  kind: UdlMemberKind;
  name: string;
  /** Data type (`%String`, `list Of %String`) or, for methods/queries, the return/query type. */
  type?: string;
  /** Text inside the type's parentheses: `MAXLEN = 50` for `As %String(MAXLEN = 50)`. */
  typeParams?: string;
  /** Method/Query arguments or ForeignKey properties: text inside the parentheses. */
  args?: string;
  /** Parameter default value, raw. */
  value?: string;
  /** Index `On` text, e.g. `(Name, Id)`. */
  on?: string;
  /** ForeignKey `References` text, e.g. `My.City(Id)`. */
  references?: string;
  keywords: UdlKeyword[];
  doc: string[];
  docStartLine?: number;
  startLine: number;
  headerEndLine: number;
  hasBody: boolean;
  /** Line of the opening `{` (same as headerEndLine) when hasBody. */
  bodyStartLine?: number;
  endLine: number;
  /** Raw declaration text (startLine..headerEndLine), without trailing `;` / `{`. */
  headerText: string;
}

export interface UdlError {
  line: number;
  message: string;
}

export interface UdlClassInfo {
  name: string | null;
  extends: string[];
  keywords: UdlKeyword[];
  doc: string[];
  docStartLine?: number;
  startLine: number;
  headerEndLine: number;
  /** Line of the class's closing `}`, null if missing. */
  endLine: number | null;
  members: UdlMember[];
  errors: UdlError[];
}

const MEMBER_KINDS: Record<string, UdlMemberKind> = {
  parameter: "Parameter",
  property: "Property",
  relationship: "Relationship",
  method: "Method",
  classmethod: "ClassMethod",
  clientmethod: "ClientMethod",
  index: "Index",
  foreignkey: "ForeignKey",
  query: "Query",
  trigger: "Trigger",
  xdata: "XData",
  storage: "Storage",
  projection: "Projection",
};
const BODIED = new Set<UdlMemberKind>([
  "Method",
  "ClassMethod",
  "ClientMethod",
  "Query",
  "Trigger",
  "XData",
  "Storage",
]);

const MEMBER_RE = /^\s*(Parameter|Property|Relationship|Method|ClassMethod|ClientMethod|Index|ForeignKey|Query|Trigger|XData|Storage|Projection)\s+(?=\S)/i;
const NAME_RE = /^("(?:[^"]|"")*"|[^\s(\[;{]+)/;
const COL0_CLOSE_RE = /^\}\s*$/;
const INDENT_CLOSE_RE = /^\s*\}\s*$/;

export interface HeaderScan {
  text: string;
  endLine: number; // 0-based
  endCol: number;
  terminator: ";" | "{" | null;
}

/** Reads a declaration starting at (line, col) up to its `;` or (if bodied) opening `{`. */
export function scanHeader(lines: string[], startLine: number, startCol: number, bodied: boolean): HeaderScan {
  let inStr = false;
  let paren = 0;
  let bracket = 0;
  let brace = 0; // braces nested inside (...) or [...] — code values like SqlComputeCode = {..}
  let text = "";
  for (let li = startLine; li < lines.length; li++) {
    const line = lines[li];
    if (li > startLine && !inStr && paren === 0 && bracket === 0 && COL0_CLOSE_RE.test(line)) {
      return { text, endLine: li - 1, endCol: 0, terminator: null };
    }
    for (let c = li === startLine ? startCol : 0; c < line.length; c++) {
      const ch = line[c];
      if (inStr) {
        text += ch;
        if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') {
        inStr = true;
        text += ch;
        continue;
      }
      if (brace > 0) {
        if (ch === "{") brace++;
        else if (ch === "}") brace--;
        text += ch;
        continue;
      }
      if (paren === 0 && bracket === 0 && ch === "/" && line[c + 1] === "/") break;
      if (ch === "(") paren++;
      else if (ch === ")") paren = Math.max(0, paren - 1);
      else if (ch === "[") bracket++;
      else if (ch === "]") bracket = Math.max(0, bracket - 1);
      else if (ch === "{") {
        if (paren > 0 || bracket > 0) brace++;
        else if (bodied) return { text, endLine: li, endCol: c, terminator: "{" };
      } else if (ch === ";" && paren === 0 && bracket === 0) {
        return { text, endLine: li, endCol: c, terminator: ";" };
      }
      text += ch;
    }
    inStr = false; // strings never span lines in declarations; avoid swallowing the rest
    text += "\n";
  }
  return { text, endLine: lines.length - 1, endCol: 0, terminator: null };
}

/**
 * Fallback body-end search by brace counting. `fromLine` is 0-based and `fromCol` is the column
 * of the opening `{`. Returns the 0-based line where the depth returns to 0, or null.
 */
function findBodyEndByBraces(lines: string[], fromLine: number, fromCol: number): number | null {
  let depth = 0;
  let inBlock = false;
  for (let li = fromLine; li < lines.length; li++) {
    const line = lines[li];
    let inStr = false;
    for (let c = li === fromLine ? fromCol : 0; c < line.length; c++) {
      const ch = line[c];
      if (inBlock) {
        if (ch === "*" && line[c + 1] === "/") {
          inBlock = false;
          c++;
        }
        continue;
      }
      if (inStr) {
        if (ch === '"') inStr = false; // `""` closes and reopens, which is equivalent
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === "/" && line[c + 1] === "*") {
        inBlock = true;
        c++;
      } else if ((ch === "/" && line[c + 1] === "/") || ch === ";") break;
      else if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) return li;
      }
    }
  }
  return null;
}

/** Splits at top-level occurrences of `sep` (outside strings, (), [] and {}). */
function splitTopLevel(text: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inStr = false;
  let current = "";
  for (const ch of text) {
    if (inStr) {
      current += ch;
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === sep && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

export function parseKeywordList(inner: string): UdlKeyword[] {
  const keywords: UdlKeyword[] = [];
  for (const piece of splitTopLevel(inner, ",")) {
    const trimmed = piece.trim();
    if (!trimmed) continue;
    const parts = splitTopLevel(trimmed, "=");
    const name = parts[0].trim();
    if (!name) continue;
    if (parts.length === 1) keywords.push({ name });
    else keywords.push({ name, value: parts.slice(1).join("=").trim() });
  }
  return keywords;
}

/** Returns the index of the `close` matching the opener at `open`, string-aware, or -1. */
function matchClose(text: string, open: number): number {
  const opener = text[open];
  const closer = opener === "(" ? ")" : opener === "[" ? "]" : "}";
  let depth = 0;
  let inStr = false;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === opener) depth++;
    else if (ch === closer) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Pulls the last top-level `[ ... ]` group out of `text`. */
function extractKeywordGroup(text: string): { rest: string; keywords: UdlKeyword[] } {
  let inStr = false;
  let paren = 0;
  let last: { start: number; end: number } | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "(") paren++;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "[" && paren === 0) {
      const end = matchClose(text, i);
      if (end === -1) break;
      last = { start: i, end };
      i = end;
    }
  }
  if (!last) return { rest: text, keywords: [] };
  return {
    rest: (text.slice(0, last.start) + " " + text.slice(last.end + 1)).trim(),
    keywords: parseKeywordList(text.slice(last.start + 1, last.end)),
  };
}

/** Parses an optional leading `(...)` group; returns inner text and the remainder. */
function takeParens(text: string): { inner: string | undefined; rest: string } {
  const t = text.trimStart();
  if (t[0] !== "(") return { inner: undefined, rest: t };
  const end = matchClose(t, 0);
  if (end === -1) return { inner: t.slice(1).trim(), rest: "" };
  return { inner: t.slice(1, end).trim(), rest: t.slice(end + 1).trim() };
}

/** Parses `As Type(params)` at the start of `text`. */
function takeAs(text: string): { type?: string; typeParams?: string; rest: string } {
  const m = /^As\s+((?:(?:list|array)\s+Of\s+)?[^\s(=]+)/i.exec(text.trimStart());
  if (!m) return { rest: text.trim() };
  const { inner, rest } = takeParens(text.trimStart().slice(m[0].length));
  return { type: m[1], typeParams: inner, rest };
}

function parseMember(
  kind: UdlMemberKind,
  keywordEnd: number,
  firstLine: string,
  headerText: string,
): { name: string; fields: Partial<UdlMember>; keywords: UdlKeyword[] } | null {
  void firstLine;
  const body = headerText.slice(keywordEnd).replace(/\s*\n\s*/g, " ").trim();
  const nameMatch = NAME_RE.exec(body);
  if (!nameMatch) return null;
  const name = nameMatch[1];
  const { rest, keywords } = extractKeywordGroup(body.slice(name.length));
  const fields: Partial<UdlMember> = {};
  let remaining = rest.trim();
  if (kind === "Method" || kind === "ClassMethod" || kind === "ClientMethod" || kind === "Query" || kind === "ForeignKey") {
    const parens = takeParens(remaining);
    if (parens.inner !== undefined) fields.args = parens.inner;
    remaining = parens.rest;
  }
  if (kind === "Index") {
    const m = /^On\s+/i.exec(remaining);
    if (m) fields.on = remaining.slice(m[0].length).trim();
    return { name, fields, keywords };
  }
  if (kind === "ForeignKey") {
    const m = /^References\s+/i.exec(remaining);
    if (m) fields.references = remaining.slice(m[0].length).trim();
    return { name, fields, keywords };
  }
  const as = takeAs(remaining);
  if (as.type !== undefined) fields.type = as.type;
  if (as.typeParams !== undefined) fields.typeParams = as.typeParams;
  remaining = as.rest;
  if (kind === "Parameter" && remaining.startsWith("=")) fields.value = remaining.slice(1).trim();
  return { name, fields, keywords };
}

function collectDoc(lines: string[], beforeIdx: number): { doc: string[]; startIdx: number } {
  const doc: string[] = [];
  let i = beforeIdx - 1;
  while (i >= 0 && lines[i].trimStart().startsWith("///")) {
    doc.unshift(lines[i].trimStart().replace(/^\/\/\/ ?/, "").trimEnd());
    i--;
  }
  return { doc, startIdx: i + 1 };
}

export function parseUdlClass(text: string): UdlClassInfo {
  const info: UdlClassInfo = {
    name: null,
    extends: [],
    keywords: [],
    doc: [],
    startLine: 0,
    headerEndLine: 0,
    endLine: null,
    members: [],
    errors: [],
  };
  try {
    parseInto(String(text ?? "").split(/\r?\n/), info);
  } catch (error) {
    info.errors.push({ line: 0, message: `Parser failure: ${String(error)}` });
  }
  return info;
}

function parseInto(lines: string[], info: UdlClassInfo): void {
  // 1. Locate the `Class` declaration, skipping Import/Include/comments/blank lines.
  let classIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t || t.startsWith("//") || /^(Import|Include|IncludeGenerator)\b/i.test(t)) continue;
    if (/^Class\s/i.test(t)) {
      classIdx = i;
      break;
    }
    info.errors.push({ line: i + 1, message: "Expected a Class declaration" });
    return;
  }
  if (classIdx === -1) {
    info.errors.push({ line: 1, message: "No Class declaration found" });
    return;
  }

  const classLine = lines[classIdx];
  const classCol = classLine.search(/\S/);
  const head = scanHeader(lines, classIdx, classCol, true);
  const doc = collectDoc(lines, classIdx);
  info.doc = doc.doc;
  if (doc.doc.length) info.docStartLine = doc.startIdx + 1;
  info.startLine = classIdx + 1;
  info.headerEndLine = head.endLine + 1;

  const headText = head.text.replace(/\s*\n\s*/g, " ").trim().replace(/^Class\s+/i, "");
  const nameMatch = NAME_RE.exec(headText);
  info.name = nameMatch ? nameMatch[1] : null;
  const { rest, keywords } = extractKeywordGroup(nameMatch ? headText.slice(nameMatch[0].length) : headText);
  info.keywords = keywords;
  const ext = /^Extends\s*(\([^)]*\)|[^\s\[{]+)/i.exec(rest.trim());
  if (ext) {
    info.extends = ext[1]
      .replace(/^\(|\)$/g, "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (head.terminator !== "{") {
    info.errors.push({ line: info.headerEndLine, message: "Class declaration has no opening brace" });
    return;
  }

  // Empty/one-line class: `Class A {}`.
  const afterBrace = lines[head.endLine].slice(head.endCol + 1);
  if (INDENT_CLOSE_RE.test(afterBrace) && afterBrace.trim() === "}") {
    info.endLine = head.endLine + 1;
    return;
  }

  // 2. Members.
  let i = head.endLine + 1;
  let closed = false;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//")) {
      i++;
      continue;
    }
    if (INDENT_CLOSE_RE.test(line)) {
      info.endLine = i + 1;
      closed = true;
      break;
    }
    const m = MEMBER_RE.exec(line);
    if (!m) {
      info.errors.push({ line: i + 1, message: `Unexpected line: ${trimmed.slice(0, 40)}` });
      i++;
      continue;
    }
    const kind = MEMBER_KINDS[m[1].toLowerCase()];
    const bodied = BODIED.has(kind);
    const header = scanHeader(lines, i, 0, bodied);
    const parsed = parseMember(kind, m[0].length, line, header.text);
    const startIdx = i;
    const memberDoc = collectDoc(lines, startIdx);
    let endIdx = header.endLine;
    let hasBody = false;
    if (header.terminator === "{") {
      hasBody = true;
      endIdx = findBodyEnd(lines, header.endLine, header.endCol, /^\s/.test(line), info);
    } else if (header.terminator === null) {
      info.errors.push({ line: startIdx + 1, message: `Unterminated declaration: ${kind}` });
    }
    if (!parsed) {
      info.errors.push({ line: startIdx + 1, message: `Could not read the name of the ${kind}` });
    } else {
      info.members.push({
        kind,
        name: parsed.name,
        ...parsed.fields,
        keywords: parsed.keywords,
        doc: memberDoc.doc,
        ...(memberDoc.doc.length ? { docStartLine: memberDoc.startIdx + 1 } : {}),
        startLine: startIdx + 1,
        headerEndLine: header.endLine + 1,
        hasBody,
        ...(hasBody ? { bodyStartLine: header.endLine + 1 } : {}),
        endLine: endIdx + 1,
        headerText: header.text.trim(),
      });
    }
    i = Math.max(endIdx, header.endLine, startIdx) + 1;
  }
  if (!closed) info.errors.push({ line: lines.length, message: "Missing closing brace of the class" });
}

/** Returns the 0-based last line of a body whose `{` is at (braceLine, braceCol). */
function findBodyEnd(
  lines: string[],
  braceLine: number,
  braceCol: number,
  indentedDecl: boolean,
  info: UdlClassInfo,
): number {
  // Same-line body: `{ Quit 1 }`.
  const sameLine = findBodyEndByBraces([lines[braceLine]], 0, braceCol);
  if (sameLine === 0) return braceLine;
  // An indented declaration means an indented class: its col-0 `}` would be the class's own.
  if (!indentedDecl) {
    for (let li = braceLine + 1; li < lines.length; li++) {
      if (COL0_CLOSE_RE.test(lines[li])) return li;
    }
  }
  const byBraces = findBodyEndByBraces(lines, braceLine, braceCol);
  if (byBraces !== null) return byBraces;
  info.errors.push({ line: braceLine + 1, message: "Unterminated member body" });
  return lines.length - 1;
}
