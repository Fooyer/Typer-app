import type * as Monaco from "monaco-editor";
import { OBJECTSCRIPT_LANGUAGE_IDS } from "./objectscript-language";

export type SymbolKindName =
  | "class"
  | "method"
  | "classmethod"
  | "clientmethod"
  | "property"
  | "relationship"
  | "parameter"
  | "index"
  | "query"
  | "xdata"
  | "trigger"
  | "foreignkey"
  | "projection"
  | "storage"
  | "label";

/** Lines are 1-based; columns are 1-based with an exclusive end, like Monaco. */
export interface ParsedSymbol {
  name: string;
  kind: SymbolKindName;
  detail?: string;
  startLine: number;
  endLine: number;
  selectionLine: number;
  selectionStartColumn: number;
  selectionEndColumn: number;
}

export interface FoldRange {
  start: number;
  end: number;
  kind?: "comment" | "region";
}

const NAME = String.raw`(%?[A-Za-z_][\w]*|"(?:[^"]|"")*")`;
const CLASS_RE = /^Class\s+(%?[A-Za-z_][\w.]*)/i;
const MEMBER_RE = new RegExp(
  String.raw`^(ClassMethod|Method|ClientMethod|Property|Relationship|Parameter|Index|Query|XData|Trigger|ForeignKey|Projection|Storage)\s+${NAME}`,
  "i",
);
const LABEL_RE = /^(%?[A-Za-z0-9_][\w]*)(?=$|[\s(;])/;

const MEMBER_KINDS: Record<string, SymbolKindName> = {
  classmethod: "classmethod",
  method: "method",
  clientmethod: "clientmethod",
  property: "property",
  relationship: "relationship",
  parameter: "parameter",
  index: "index",
  query: "query",
  xdata: "xdata",
  trigger: "trigger",
  foreignkey: "foreignkey",
  projection: "projection",
  storage: "storage",
};

const MAX_DETAIL = 80;

function clip(text: string): string {
  return text.length > MAX_DETAIL ? `${text.slice(0, MAX_DETAIL - 1)}…` : text;
}

interface ScanResult {
  /** 1-based last line of the member. */
  end: number;
  /** Declaration text before the body / terminating `;`, whitespace-collapsed. */
  decl: string;
}

/** Finds where a member ends: the `}` closing its body, or the `;` ending a bodiless declaration.
 * `raw` (XData/Storage) counts braces only, since their content is XML/JSON, not ObjectScript. */
function scanMember(lines: string[], startIdx: number, startCol: number, raw: boolean): ScanResult {
  let depth = 0;
  let braced = false;
  let inBlock = false;
  let decl = "";
  const result = (idx: number): ScanResult => ({ end: idx + 1, decl: decl.replace(/\s+/g, " ").trim() });

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    // An unbraced declaration cut short by the next member keyword.
    if (i > startIdx && !braced && !inBlock && MEMBER_RE.test(line)) return result(i - 1);
    let inStr = false;
    for (let c = i === startIdx ? startCol : 0; c < line.length; c++) {
      const ch = line[c];
      if (raw) {
        if (ch === "{") {
          depth++;
          braced = true;
        } else if (ch === "}") {
          depth--;
          if (braced && depth <= 0) return result(i);
        } else if (!braced) decl += ch;
        continue;
      }
      if (inBlock) {
        if (ch === "*" && line[c + 1] === "/") {
          inBlock = false;
          c++;
        }
        continue;
      }
      if (inStr) {
        if (ch === '"') inStr = false;
        if (!braced) decl += ch;
        continue;
      }
      if (ch === '"') {
        inStr = true;
      } else if (ch === "/" && line[c + 1] === "*") {
        inBlock = true;
        c++;
        continue;
      } else if (ch === "/" && line[c + 1] === "/") {
        break;
      } else if (ch === "#" && line[c + 1] === ";") {
        break;
      } else if (ch === ";") {
        if (depth === 0 && !braced) return result(i);
        break; // comment inside a body
      } else if (ch === "{") {
        depth++;
        braced = true;
        continue;
      } else if (ch === "}") {
        depth--;
        if (braced && depth <= 0) return result(i);
        continue;
      }
      if (!braced) decl += ch;
    }
    if (!braced) decl += " ";
  }
  let last = lines.length - 1;
  while (last > startIdx && lines[last].trim() === "") last--;
  return result(last);
}

/** Advances block-comment state across a line outside any member (stops at `//`, `;` and strings). */
function updateBlockState(line: string, inBlock: boolean): boolean {
  let inStr = false;
  for (let c = 0; c < line.length; c++) {
    const ch = line[c];
    if (inBlock) {
      if (ch === "*" && line[c + 1] === "/") {
        inBlock = false;
        c++;
      }
    } else if (inStr) {
      if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === "/" && line[c + 1] === "*") {
      inBlock = true;
      c++;
    } else if ((ch === "/" && line[c + 1] === "/") || ch === ";") break;
  }
  return inBlock;
}

export function parseObjectScriptSymbols(lines: string[]): ParsedSymbol[] {
  const classIdx = lines.findIndex((l) => CLASS_RE.test(l));
  return classIdx >= 0 ? parseClass(lines, classIdx) : parseRoutine(lines);
}

function parseClass(lines: string[], classIdx: number): ParsedSymbol[] {
  const header = CLASS_RE.exec(lines[classIdx])!;
  const symbols: ParsedSymbol[] = [];
  const nameStart = header[0].length - header[1].length + 1;
  const extendsMatch = /\bExtends\s+(.*)$/i.exec(lines[classIdx]);
  const root: ParsedSymbol = {
    name: header[1],
    kind: "class",
    detail: extendsMatch ? clip(extendsMatch[1].trim()) : undefined,
    startLine: classIdx + 1,
    endLine: classIdx + 1,
    selectionLine: classIdx + 1,
    selectionStartColumn: nameStart,
    selectionEndColumn: nameStart + header[1].length,
  };
  symbols.push(root);

  let inBlock = false;
  let i = classIdx + 1;
  while (i < lines.length) {
    const line = lines[i];
    const m = inBlock ? null : MEMBER_RE.exec(line);
    if (!m) {
      inBlock = updateBlockState(line, inBlock);
      i++;
      continue;
    }
    const kind = MEMBER_KINDS[m[1].toLowerCase()];
    const rawName = m[2];
    const name = rawName.startsWith('"') ? rawName.slice(1, -1).replace(/""/g, '"') : rawName;
    const nameCol = m[0].length - rawName.length; // 0-based
    const scan = scanMember(lines, i, m[0].length, kind === "xdata" || kind === "storage");
    const detail = scan.decl ? clip(scan.decl) : undefined;
    symbols.push({
      name,
      kind,
      detail: kind === "xdata" || kind === "storage" ? undefined : detail,
      startLine: i + 1,
      endLine: Math.max(scan.end, i + 1),
      selectionLine: i + 1,
      selectionStartColumn: nameCol + 1,
      selectionEndColumn: nameCol + 1 + rawName.length,
    });
    i = Math.max(scan.end, i + 1);
  }

  let last = lines.length;
  while (last > root.startLine && lines[last - 1].trim() === "") last--;
  root.endLine = Math.max(last, ...symbols.map((s) => s.endLine));
  return symbols;
}

function parseRoutine(lines: string[]): ParsedSymbol[] {
  const symbols: ParsedSymbol[] = [];
  lines.forEach((line, idx) => {
    if (!line || /^[\s;#/]/.test(line) || /^ROUTINE\b/i.test(line)) return;
    const m = LABEL_RE.exec(line);
    if (!m) return;
    const rest = line.slice(m[1].length);
    const params = /^\s*(\([^)]*\))/.exec(rest);
    symbols.push({
      name: m[1],
      kind: "label",
      detail: params ? clip(params[1]) : undefined,
      startLine: idx + 1,
      endLine: idx + 1,
      selectionLine: idx + 1,
      selectionStartColumn: 1,
      selectionEndColumn: 1 + m[1].length,
    });
  });
  symbols.forEach((s, k) => {
    s.endLine = k + 1 < symbols.length ? symbols[k + 1].startLine - 1 : lines.length;
  });
  return symbols;
}

export function computeObjectScriptFoldingRanges(lines: string[]): FoldRange[] {
  const ranges: FoldRange[] = [];

  for (const s of parseObjectScriptSymbols(lines)) {
    if (s.kind !== "class" && s.endLine > s.startLine) ranges.push({ start: s.startLine, end: s.endLine });
  }

  // Runs of `///` doc comments.
  let runStart = -1;
  for (let i = 0; i <= lines.length; i++) {
    const isDoc = i < lines.length && /^\s*\/\/\//.test(lines[i]);
    if (isDoc && runStart < 0) runStart = i;
    if (!isDoc && runStart >= 0) {
      if (i - runStart >= 2) ranges.push({ start: runStart + 1, end: i, kind: "comment" });
      runStart = -1;
    }
  }

  // Multi-line block comments.
  let blockStart = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let inStr = false;
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (blockStart >= 0) {
        if (ch === "*" && line[c + 1] === "/") {
          if (i > blockStart) ranges.push({ start: blockStart + 1, end: i + 1, kind: "comment" });
          blockStart = -1;
          c++;
        }
      } else if (inStr) {
        if (ch === '"') inStr = false;
      } else if (ch === '"') inStr = true;
      else if (ch === "/" && line[c + 1] === "*") {
        blockStart = i;
        c++;
      } else if ((ch === "/" && line[c + 1] === "/") || ch === ";") break;
    }
  }

  // Nested `{ }` blocks (If/For/While/Try/JSON...): registering a folding provider replaces Monaco's
  // indentation folding, so these must be listed too. The closing `}` line stays visible. A `{`
  // alone on its line is a member body opener, already covered by the member range above.
  const open: number[] = [];
  let inBlockComment = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const memberOpener = line.trim() === "{";
    let inStr = false;
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (inBlockComment) {
        if (ch === "*" && line[c + 1] === "/") {
          inBlockComment = false;
          c++;
        }
      } else if (inStr) {
        if (ch === '"') inStr = false;
      } else if (ch === '"') inStr = true;
      else if (ch === "/" && line[c + 1] === "*") {
        inBlockComment = true;
        c++;
      } else if ((ch === "/" && line[c + 1] === "/") || (ch === ";" && (c === 0 || /\s/.test(line[c - 1])))) break;
      else if (ch === "{") open.push(memberOpener ? -1 : i);
      else if (ch === "}") {
        const start = open.pop();
        if (start !== undefined && start >= 0 && i - 1 > start) ranges.push({ start: start + 1, end: i });
      }
    }
  }

  return ranges.filter((r) => r.end > r.start);
}

const SYMBOL_KIND: Record<SymbolKindName, keyof typeof Monaco.languages.SymbolKind> = {
  class: "Class",
  method: "Method",
  classmethod: "Method",
  clientmethod: "Method",
  property: "Property",
  relationship: "Property",
  parameter: "Constant",
  index: "Key",
  query: "Function",
  xdata: "Struct",
  storage: "Struct",
  trigger: "Event",
  foreignkey: "Key",
  projection: "Interface",
  label: "Function",
};

let registered = false;

export function registerObjectScriptSymbols(monaco: typeof Monaco): void {
  if (registered) return;
  registered = true;

  monaco.languages.registerDocumentSymbolProvider(OBJECTSCRIPT_LANGUAGE_IDS, {
    displayName: "ObjectScript",
    provideDocumentSymbols(model) {
      const toSymbol = (s: ParsedSymbol): Monaco.languages.DocumentSymbol => ({
        name: s.name,
        detail: s.detail ?? "",
        kind: monaco.languages.SymbolKind[SYMBOL_KIND[s.kind]],
        tags: [],
        range: {
          startLineNumber: s.startLine,
          startColumn: 1,
          endLineNumber: s.endLine,
          endColumn: model.getLineMaxColumn(s.endLine),
        },
        selectionRange: {
          startLineNumber: s.selectionLine,
          startColumn: s.selectionStartColumn,
          endLineNumber: s.selectionLine,
          endColumn: s.selectionEndColumn,
        },
      });
      const parsed = parseObjectScriptSymbols(model.getLinesContent());
      if (parsed[0]?.kind !== "class") return parsed.map(toSymbol);
      const root = toSymbol(parsed[0]);
      root.children = parsed.slice(1).map(toSymbol);
      return [root];
    },
  });

  monaco.languages.registerFoldingRangeProvider(OBJECTSCRIPT_LANGUAGE_IDS, {
    provideFoldingRanges(model) {
      return computeObjectScriptFoldingRanges(model.getLinesContent()).map((r) => ({
        start: r.start,
        end: r.end,
        kind:
          r.kind === "comment"
            ? monaco.languages.FoldingRangeKind.Comment
            : r.kind === "region"
              ? monaco.languages.FoldingRangeKind.Region
              : undefined,
      }));
    },
  });
}
