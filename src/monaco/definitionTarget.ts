/**
 * Pure, line-based classification of "what is under the cursor" for Go to Definition (F12 /
 * Ctrl+click), plus the text searches that locate a definition inside a document. No Monaco and no
 * server here: resolution (fetching other documents, asking the server where an inherited member
 * comes from) lives in definitionResolver.ts. Heuristic like the rest of src/monaco — a scanner,
 * not a parser — but it covers the reference forms ObjectScript code actually uses.
 */
import { escapeRegExp, findBodyEnd, findBodyStart, findMatchingParen } from "./parameterHighlight";

export type MemberKind = "method" | "property" | "parameter" | "any";

/** Where a member access starts: `..X` (self), `##super`, `##class(C).X`, or `variable.X`. */
export type MemberRoot =
  | { type: "self" }
  | { type: "super" }
  | { type: "class"; name: string }
  | { type: "variable"; name: string };

export type DefinitionTarget =
  | { kind: "class"; name: string }
  /** `path` is the property chain between the root and the member (`..Helper.Run` → ["Helper"]). */
  | { kind: "member"; root: MemberRoot; path: string[]; member: string; memberKind: MemberKind }
  | { kind: "local"; name: string }
  /** `Do Label`, `$$Label()`, `Label^Routine`, `^Routine` (no label = top of the routine). */
  | { kind: "label"; label?: string; routine?: string }
  | { kind: "macro"; name: string }
  | { kind: "include"; name: string };

export interface DocContext {
  className: string | null;
  packageName: string | null;
  imports: string[];
  includes: string[];
  isClass: boolean;
}

const CLASS_DECLARATION = /^\s*Class\s+([%\p{L}_][\p{L}\p{N}_.]*)/iu;
const IDENT_CHAR = /[%\w]/;
const MEMBER_DECLARATION =
  /^\s*(?:Class|ClassMethod|Method|ClientMethod|Property|Relationship|Parameter|Index|Query|XData|Trigger|ForeignKey|Projection|Storage)\s/i;
/** Command words (full and abbreviated) and declaration keywords that are never a reference. */
const NON_REFERENCE_WORDS = new Set(
  (
    "break b catch close c continue do d else e elseif for f goto g halt h hang if i job j kill k " +
    "lock l merge m new n open o quit q read r return ret set s throw try tstart ts tcommit tc " +
    "trollback tro use u view v while write w xecute x zkill znspace zn ztrap zwrite zw " +
    "as of extends output byref not"
  ).split(" "),
);
const ENCLOSING_METHOD = /^\s*(?:Class|Client)?Method\s+([%\p{L}_][\p{L}\p{N}_]*)\s*\(/iu;

function splitNameList(text: string): string[] {
  return text
    .replace(/[()]/g, " ")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

export function buildDocContext(lines: string[]): DocContext {
  let className: string | null = null;
  const imports: string[] = [];
  const includes: string[] = [];
  for (const line of lines) {
    const classMatch = CLASS_DECLARATION.exec(line);
    if (classMatch) {
      className = classMatch[1];
      break;
    }
    const importMatch = /^\s*Import\s+(.+)$/i.exec(line);
    if (importMatch) imports.push(...splitNameList(importMatch[1]));
    const includeMatch = /^\s*Include\s+(.+)$/i.exec(line);
    if (includeMatch) includes.push(...splitNameList(includeMatch[1]));
  }
  if (!className) {
    for (const line of lines) {
      const match = /^\s*#include\s+([%\w.]+)/i.exec(line);
      if (match) includes.push(match[1]);
    }
  }
  const dot = className?.lastIndexOf(".") ?? -1;
  return {
    className,
    packageName: className && dot > 0 ? className.slice(0, dot) : null,
    imports,
    includes,
    isClass: className !== null,
  };
}

/** Full class names a (possibly short) name can stand for, in the order the compiler tries them:
 * `%Name` is `%Library.Name`; an unqualified name is looked up in the own package, then in each
 * `Import`ed package, then in `User`. */
export function classCandidates(name: string, ctx: DocContext): string[] {
  if (name.includes(".")) return [name];
  if (name.startsWith("%")) return [`%Library.${name.slice(1)}`, name];
  const candidates = [
    ...(ctx.packageName ? [`${ctx.packageName}.${name}`] : []),
    ...ctx.imports.map((pkg) => `${pkg}.${name}`),
    `User.${name}`,
    name,
  ];
  const seen = new Set<string>();
  return candidates.filter((c) => {
    const key = c.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Inside a "…" literal? ObjectScript escapes quotes by doubling, which keeps the count parity. */
function insideString(before: string): boolean {
  return (before.split('"').length - 1) % 2 === 1;
}

function stripStrings(text: string): string {
  return text.replace(/"(?:[^"]|"")*"/g, '""');
}

function inComment(before: string): boolean {
  const code = stripStrings(before);
  return /\/\/|\/\*|(?:^|\s);|^\s*#;/.test(code);
}

function looksLikeClassName(text: string): boolean {
  return /^%?[\w%]+(?:\.[\w%]+)+$/.test(text) || /^%\w+$/.test(text);
}

function isClassContext(prefix: string): boolean {
  return (
    /##class\(\s*$/i.test(prefix) ||
    /\b(?:As|Of|Extends)\s+$/i.test(prefix) ||
    /\bExtends\s*\([^)]*$/i.test(prefix) ||
    /\b(?:CompileAfter|DependsOn|PropertyClass)\s*=\s*\(?(?:[%\w.]+\s*,\s*)*$/i.test(prefix)
  );
}

function enclosingMethodName(lines: string[], lineIndex: number): string | null {
  for (let i = lineIndex; i >= 0; i--) {
    const match = ENCLOSING_METHOD.exec(lines[i]);
    if (match) return match[1];
  }
  return null;
}

export function classifyDefinitionTarget(
  lines: string[],
  lineNumber: number,
  column: number,
): DefinitionTarget | null {
  const line = lines[lineNumber - 1] ?? "";
  const cursor = column - 1;

  const identifier = /[%\w]+/g;
  let start = -1;
  let end = -1;
  let match: RegExpExecArray | null;
  while ((match = identifier.exec(line))) {
    if (cursor >= match.index && cursor <= match.index + match[0].length) {
      start = match.index;
      end = match.index + match[0].length;
      break;
    }
  }
  if (start < 0) return null;
  const token = line.slice(start, end);
  const before = line.slice(0, start);
  const after = line.slice(end);

  if (insideString(before)) {
    const open = before.lastIndexOf('"');
    const close = line.indexOf('"', end);
    const text = line.slice(open + 1, close < 0 ? line.length : close);
    return looksLikeClassName(text) ? { kind: "class", name: text } : null;
  }

  // Routine names may be dotted, so their span is wider than one identifier.
  let routineStart = start;
  while (routineStart > 0 && /[%\w.]/.test(line[routineStart - 1])) routineStart--;
  if (line[routineStart - 1] === "^") {
    const routine = /^[%\w.]+/.exec(line.slice(routineStart))![0];
    const head = line.slice(0, routineStart - 1);
    const labelMatch = /(?:\$\$|(?:^|[^\w%$.^]))([%\w]+)$/.exec(head);
    if (labelMatch) return { kind: "label", label: labelMatch[1], routine };
    if (/(?:\$\$|\b(?:do|d|goto|g|job|j)(?::\S+)?\s+)$/i.test(head)) return { kind: "label", routine };
    return null; // ^Global
  }
  if (after.startsWith("^") && /^\^[%\w]/.test(after) && !before.endsWith(".")) {
    return { kind: "label", label: token, routine: /^\^([%\w.]+)/.exec(after)![1] };
  }

  if (inComment(before)) {
    let full = token;
    const wide = /[%\w.]+/g;
    while ((match = wide.exec(line))) {
      if (cursor >= match.index && cursor <= match.index + match[0].length) full = match[0];
    }
    full = full.replace(/^\.+|\.+$/g, "");
    return looksLikeClassName(full) ? { kind: "class", name: full } : null;
  }

  if (before.endsWith("$$$")) return { kind: "macro", name: token };
  if (before.endsWith("$$")) return { kind: "label", label: token };

  if (before.endsWith("##")) {
    if (token.toLowerCase() !== "super") return null;
    const method = enclosingMethodName(lines, lineNumber - 1);
    return method
      ? { kind: "member", root: { type: "super" }, path: [], member: method, memberKind: "method" }
      : null;
  }

  if (before.endsWith("#")) {
    if (/(?:^|[^.])\.\.#$/.test(before)) {
      return { kind: "member", root: { type: "self" }, path: [], member: token, memberKind: "parameter" };
    }
    const classParam = /##class\(\s*([%\w.]+)\s*\)\.#$/i.exec(before);
    if (classParam) {
      return {
        kind: "member",
        root: { type: "class", name: classParam[1] },
        path: [],
        member: token,
        memberKind: "parameter",
      };
    }
    return null; // #define, #include, ...
  }

  const instanceVar = /^[irm]%([\w%]+)$/.exec(token);
  if (instanceVar && !before.endsWith(".")) {
    return {
      kind: "member",
      root: { type: "self" },
      path: [],
      member: instanceVar[1],
      memberKind: "property",
    };
  }

  // Dotted chain around the cursor: `a.b.c`, `..a.b`, `##class(X).a`, `$System.X.Y`.
  let chainStart = start;
  while (
    line[chainStart - 1] === "." &&
    chainStart >= 2 &&
    IDENT_CHAR.test(line[chainStart - 2]) &&
    line[chainStart - 2] !== "."
  ) {
    let k = chainStart - 1;
    while (k > 0 && IDENT_CHAR.test(line[k - 1])) k--;
    chainStart = k;
  }
  let chainEnd = end;
  while (line[chainEnd] === "." && IDENT_CHAR.test(line[chainEnd + 1] ?? "")) {
    chainEnd++;
    while (chainEnd < line.length && IDENT_CHAR.test(line[chainEnd])) chainEnd++;
  }
  const segments = line.slice(chainStart, end).split(".");
  const idx = segments.length - 1;
  const member = segments[idx];
  const memberKind: MemberKind = after.startsWith("(") ? "method" : "any";
  const prefix = line.slice(0, chainStart);
  const fullName = line.slice(chainStart, chainEnd);

  if (/(?:^|[^.])\.\.$/.test(prefix)) {
    return { kind: "member", root: { type: "self" }, path: segments.slice(0, idx), member, memberKind };
  }
  const classCall = /##class\(\s*([%\w.]+)\s*\)\s*\.$/i.exec(prefix);
  if (classCall) {
    return {
      kind: "member",
      root: { type: "class", name: classCall[1] },
      path: segments.slice(0, idx),
      member,
      memberKind,
    };
  }
  if (prefix.endsWith("$")) {
    if (segments[0].toLowerCase() !== "system" || prefix.endsWith("$$")) return null;
    if (idx === 0) return null;
    const systemClass = `%SYSTEM.${segments[1]}`;
    if (idx === 1) return { kind: "class", name: systemClass };
    return {
      kind: "member",
      root: { type: "class", name: systemClass },
      path: segments.slice(2, idx),
      member,
      memberKind,
    };
  }
  if (isClassContext(prefix)) return { kind: "class", name: fullName };
  if (
    /^\s*(?:Include|IncludeGenerator)\s+\(?(?:[%\w.]+\s*,\s*)*$/i.test(prefix) ||
    /^\s*#include\s+$/i.test(prefix)
  ) {
    return { kind: "include", name: fullName };
  }
  if (/^\s*Import\s/i.test(prefix) || /^\s*Import\s*$/i.test(prefix)) return null;
  if (MEMBER_DECLARATION.test(line)) return null;
  if (/^\s*[{}]?\s*$/.test(prefix) && /^\s*Import\b/i.test(line)) return null;

  if (idx > 0) {
    return {
      kind: "member",
      root: { type: "variable", name: segments[0] },
      path: segments.slice(1, idx),
      member,
      memberKind,
    };
  }
  if (line[end] === ".") return { kind: "local", name: token };

  if (/^\d/.test(token)) return null;
  if (NON_REFERENCE_WORDS.has(token.toLowerCase()) && /^(?:[\s:{]|$)/.test(after)) return null;
  if (/\b(?:do|d|goto|g|job|j)(?::\S+)?\s+$/i.test(prefix)) return { kind: "label", label: token };
  // A label at column 1 (its own declaration) is not a reference.
  if (start === 0) return null;
  return { kind: "local", name: token };
}

const MEMBER_KEYWORDS: Record<MemberKind, string> = {
  method: "(?:Class|Client)?Method|Query",
  property: "Property|Relationship",
  parameter: "Parameter",
  any: "(?:Class|Client)?Method|Query|Property|Relationship|Parameter|Index|XData|Trigger|ForeignKey|Projection|Storage",
};

/** 1-based line of a member's declaration (exact-case first, then case-insensitive), or null.
 * A missing `NameGet`/`NameSet` method falls back to the `Name` property behind the accessor. */
export function findMemberLine(content: string, member: string, kind: MemberKind): number | null {
  const pattern = new RegExp(`^\\s*(?:${MEMBER_KEYWORDS[kind]})\\s+"?([%\\w]+)"?(?=[\\s(;\\[]|$)`, "i");
  const lines = content.split("\n");
  let caseInsensitive: number | null = null;
  for (let i = 0; i < lines.length; i++) {
    const match = pattern.exec(lines[i]);
    if (!match) continue;
    if (match[1] === member) return i + 1;
    if (caseInsensitive === null && match[1].toLowerCase() === member.toLowerCase()) caseInsensitive = i + 1;
  }
  if (caseInsensitive !== null) return caseInsensitive;
  const accessor = /^(.+)(?:Get|Set)$/.exec(member);
  if (accessor && (kind === "method" || kind === "any")) {
    return findMemberLine(content, accessor[1], "property");
  }
  return null;
}

/** Line range (0-based, inclusive) of the method body enclosing `lineIndex`, if any. */
function enclosingMethodRange(lines: string[], lineIndex: number): { sig: number; from: number; to: number } | null {
  for (let i = Math.min(lineIndex, lines.length - 1); i >= 0; i--) {
    if (!ENCLOSING_METHOD.test(lines[i])) {
      if (i < lineIndex && /^}/.test(lines[i])) return null; // left the previous member
      continue;
    }
    const body = findBodyStart(lines, i, Math.max(0, lines[i].indexOf("(")));
    if (!body) return null;
    const bodyEnd = findBodyEnd(lines, body.line, body.col);
    const to = bodyEnd?.line ?? lines.length - 1;
    if (lineIndex > to) return null;
    return { sig: i, from: body.line, to };
  }
  return null;
}

/** 1-based line of `label` at column 1, searching the method around `nearLine` first. */
export function findLabelLine(lines: string[], label: string, nearLine?: number): number | null {
  const pattern = new RegExp(`^${escapeRegExp(label)}(?=[\\s(]|$)`);
  if (nearLine !== undefined) {
    const range = enclosingMethodRange(lines, nearLine - 1);
    if (range) {
      for (let i = range.from; i <= range.to; i++) if (pattern.test(lines[i])) return i + 1;
    }
  }
  for (let i = 0; i < lines.length; i++) {
    if (pattern.test(lines[i]) && !MEMBER_DECLARATION.test(lines[i])) return i + 1;
  }
  return null;
}

/** 1-based line of `#define Name` / `#def1arg Name`. */
export function findMacroLine(lines: string[], name: string): number | null {
  const pattern = new RegExp(`^\\s*#\\s*(?:define|def1arg)\\s+${escapeRegExp(name)}(?=[\\s(]|$)`, "i");
  for (let i = 0; i < lines.length; i++) if (pattern.test(lines[i])) return i + 1;
  return null;
}

/** Where a local variable is first declared in the scope around `lineNumber`: a formal parameter
 * of the enclosing method (or routine label), else its first `Set`/`New`/`For`/`Catch`. */
export function findLocalDeclaration(
  lines: string[],
  lineNumber: number,
  name: string,
): { line: number; column: number } | null {
  const isClass = lines.some((l) => CLASS_DECLARATION.test(l));
  let sig = -1;
  let from = -1;
  let to = -1;
  if (isClass) {
    const range = enclosingMethodRange(lines, lineNumber - 1);
    if (!range) return null;
    ({ sig, from, to } = range);
  } else {
    for (let i = lineNumber - 1; i >= 0; i--) {
      if (/^[%\w]+(?=[\s(]|$)/.test(lines[i]) && !/^ROUTINE\b/.test(lines[i])) {
        sig = i;
        break;
      }
    }
    from = sig + 1;
    to = lines.length - 1;
    for (let i = from; i < lines.length; i++) {
      if (/^[%\w]+(?=[\s(]|$)/.test(lines[i])) {
        to = i - 1;
        break;
      }
    }
  }

  const escaped = escapeRegExp(name);
  if (sig >= 0) {
    const open = lines[sig].indexOf("(");
    const close = open >= 0 ? findMatchingParen(lines[sig], open) : -1;
    const lastSigLine = close >= 0 || open < 0 ? sig : Math.max(sig, from - 1);
    const param = new RegExp(`(?:^|[(,])\\s*(?:(?:Output|ByRef)\\s+)?(${escaped})(?=\\s|,|\\)|=|$)`, "gi");
    for (let i = sig; i <= lastSigLine; i++) {
      const text = i === sig ? lines[i].slice(0, close >= 0 ? close + 1 : undefined) : lines[i];
      let m: RegExpExecArray | null;
      param.lastIndex = 0;
      while ((m = param.exec(text))) {
        if (m[1] !== name) continue;
        return { line: i + 1, column: m.index + m[0].length - name.length + 1 };
      }
    }
  }

  const occurrence = new RegExp(`(?<![\\w%.$#^])${escaped}(?![\\w%])`, "g");
  for (let i = Math.max(0, from); i <= to && i < lines.length; i++) {
    const text = lines[i];
    let m: RegExpExecArray | null;
    occurrence.lastIndex = 0;
    while ((m = occurrence.exec(text))) {
      const head = stripStrings(text.slice(0, m.index));
      const tail = text.slice(m.index + name.length);
      if (insideString(text.slice(0, m.index))) continue;
      const assigned =
        /\b(?:set|s|for|f)\s+[^"]*$/i.test(head) && /^\s*(?:=|,[^=]*=|\))/.test(tail);
      const declared =
        /\b(?:new|n)\s+(?:\(?[%\w]+\s*,\s*)*\(?$/i.test(head) || /\bcatch\s+\(?$/i.test(head);
      if (assigned || declared) return { line: i + 1, column: m.index + 1 };
    }
  }
  return null;
}
