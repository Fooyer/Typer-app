/**
 * Turns a DefinitionTarget (definitionTarget.ts) into a concrete location: which document, which
 * line. Everything that needs the outside world — another document's source, the server's compiled
 * dictionary, a variable's inferred type — comes in through `DefinitionHost`, so this stays testable
 * and works (with less reach) without a connection.
 */
import {
  buildDocContext,
  classCandidates,
  findLabelLine,
  findLocalDeclaration,
  findMacroLine,
  findMemberLine,
  type DefinitionTarget,
  type DocContext,
  type MemberKind,
} from "./definitionTarget";
import { parseSuperclasses } from "./objectscriptTypeResolver";
import { escapeRegExp } from "./parameterHighlight";

export interface DefinitionHost {
  /** Source of a document (`Pkg.Cls.cls`, `Rtn.mac`, `Inc.inc`): open tab first, else the server. */
  fetchDocument(docName: string): Promise<string | null>;
  /** The class that actually defines `member` as seen from `className` (the server's compiled
   * `Origin`), or null when unknown / no connection. */
  memberOrigin(className: string, member: string, kind: MemberKind): Promise<string | null>;
  /** Declared type of a property, from the server's compiled dictionary (null when unknown). */
  propertyType(className: string, property: string): Promise<string | null>;
  /** Inferred class of a local variable at the cursor (see resolveVariableType). */
  variableType(name: string): Promise<string | null>;
}

export interface DefinitionLocation {
  /** null = the current document. */
  docName: string | null;
  line: number;
  column?: number;
  /** Source of `docName` when it was already fetched, so the opener needn't fetch it again. */
  content?: string;
}

export type DefinitionResult = { location: DefinitionLocation } | { error: string };

/** Classes always included by the class compiler, so `$$$OK`/`$$$ISERR` resolve without an
 * explicit `Include`. */
const IMPLICIT_CLASS_INCLUDES = ["%occInclude"];
const MAX_DOCUMENTS = 40;

interface FetchedClass {
  name: string;
  content: string;
  current: boolean;
}

export async function resolveDefinition(
  target: DefinitionTarget,
  lines: string[],
  lineNumber: number,
  host: DefinitionHost,
): Promise<DefinitionResult> {
  const ctx = buildDocContext(lines);
  const currentText = lines.join("\n");
  const isCurrent = (name: string) => !!ctx.className && ctx.className.toLowerCase() === name.toLowerCase();

  async function fetchClass(candidates: string[]): Promise<FetchedClass | null> {
    for (const name of candidates) {
      if (isCurrent(name)) return { name: ctx.className!, content: currentText, current: true };
      const content = await host.fetchDocument(`${name}.cls`);
      if (content !== null) return { name, content, current: false };
    }
    return null;
  }

  function at(cls: FetchedClass, line: number): DefinitionResult {
    return cls.current
      ? { location: { docName: null, line } }
      : { location: { docName: `${cls.name}.cls`, line, content: cls.content } };
  }

  /** Finds `member` starting at each class in `starts` (each a candidate list for one class). */
  async function locateMember(
    starts: string[][],
    member: string,
    kind: MemberKind,
    label: string,
  ): Promise<DefinitionResult> {
    // 1. Declared directly in a start class (also catches unsaved edits of the current document).
    const fetchedStarts: (FetchedClass | null)[] = [];
    for (const candidates of starts) {
      const cls = await fetchClass(candidates);
      fetchedStarts.push(cls);
      const line = cls ? findMemberLine(cls.content, member, kind) : null;
      if (cls && line) return at(cls, line);
    }

    // 2. The server knows where an inherited member comes from.
    for (const cls of fetchedStarts) {
      if (!cls) continue;
      const origin = await host.memberOrigin(cls.name, member, kind);
      if (!origin) continue;
      const owner = await fetchClass([origin]);
      const line = owner ? findMemberLine(owner.content, member, kind) : null;
      if (owner && line) return at(owner, line);
    }

    // 3. Walk the Extends chain by source (no compiled info, e.g. never-compiled classes).
    const visited = new Set<string>();
    const queue: { candidates: string[]; ctx: DocContext }[] = [];
    const enqueueSupers = (cls: FetchedClass) => {
      const superCtx = buildDocContext(cls.content.split("\n"));
      for (const name of parseSuperclasses(cls.content)) {
        queue.push({ candidates: classCandidates(name, superCtx), ctx: superCtx });
      }
    };
    for (const cls of fetchedStarts) {
      if (!cls) continue;
      visited.add(cls.name.toLowerCase());
      enqueueSupers(cls);
    }
    while (queue.length > 0 && visited.size < MAX_DOCUMENTS) {
      const { candidates } = queue.shift()!;
      if (candidates.some((c) => visited.has(c.toLowerCase()))) continue;
      const cls = await fetchClass(candidates);
      if (!cls || visited.has(cls.name.toLowerCase())) continue;
      visited.add(cls.name.toLowerCase());
      const line = findMemberLine(cls.content, member, kind);
      if (line) return at(cls, line);
      enqueueSupers(cls);
    }
    return { error: `"${member}" não encontrado em ${label} nem nas superclasses.` };
  }

  /** Class (as candidate list) reached by following `path` properties from `start`. */
  async function followPath(start: string[], path: string[]): Promise<string[] | { error: string }> {
    let candidates = start;
    for (const property of path) {
      const cls = await fetchClass(candidates);
      let type: string | null = null;
      if (cls) {
        const declared = new RegExp(
          `^\\s*(?:Property|Relationship)\\s+${escapeRegExp(property)}\\s+As\\s+([%\\w.]+)`,
          "im",
        ).exec(cls.content);
        type = declared?.[1] ?? null;
        if (!type) type = await host.propertyType(cls.name, property);
      }
      if (!type) return { error: `Não foi possível descobrir o tipo de "${property}".` };
      const typeCtx = cls ? buildDocContext(cls.content.split("\n")) : ctx;
      candidates = classCandidates(type, typeCtx);
    }
    return candidates;
  }

  switch (target.kind) {
    case "class": {
      const cls = await fetchClass(classCandidates(target.name, ctx));
      if (!cls) return { error: `Classe "${target.name}" não encontrada.` };
      const line = cls.content.split("\n").findIndex((l) => /^\s*Class\s/i.test(l)) + 1;
      return at(cls, line || 1);
    }

    case "member": {
      const { root } = target;
      let start: string[][];
      let label: string;
      if (root.type === "self") {
        if (!ctx.className) return { error: "`..` só funciona dentro de uma classe." };
        start = [[ctx.className]];
        label = ctx.className;
      } else if (root.type === "super") {
        start = parseSuperclasses(currentText).map((name) => classCandidates(name, ctx));
        if (start.length === 0) return { error: "Esta classe não tem superclasse para ##super." };
        label = "as superclasses";
      } else if (root.type === "class") {
        start = [classCandidates(root.name, ctx)];
        label = root.name;
      } else {
        const type = await host.variableType(root.name);
        if (!type) return { error: `Não foi possível inferir a classe de "${root.name}".` };
        start = [classCandidates(type, ctx)];
        label = type;
      }
      if (target.path.length > 0) {
        const followed = await followPath(start[0], target.path);
        if ("error" in followed) return followed;
        start = [followed];
        label = followed[0];
      }
      return locateMember(start, target.member, target.memberKind, label);
    }

    case "local": {
      const found = findLocalDeclaration(lines, lineNumber, target.name);
      if (!found) return { error: `Declaração de "${target.name}" não encontrada neste método.` };
      return { location: { docName: null, line: found.line, column: found.column } };
    }

    case "label": {
      if (!target.routine) {
        const line = findLabelLine(lines, target.label!, lineNumber);
        return line
          ? { location: { docName: null, line } }
          : { error: `Label "${target.label}" não encontrado neste documento.` };
      }
      for (const ext of ["mac", "int", "inc"]) {
        const docName = `${target.routine}.${ext}`;
        const content = await host.fetchDocument(docName);
        if (content === null) continue;
        const line = target.label ? findLabelLine(content.split("\n"), target.label) : null;
        return { location: { docName, line: line ?? 1, content } };
      }
      return { error: `Rotina "${target.routine}" não encontrada.` };
    }

    case "include": {
      const docName = `${target.name}.inc`;
      const content = await host.fetchDocument(docName);
      return content === null
        ? { error: `Include "${target.name}" não encontrado.` }
        : { location: { docName, line: 1, content } };
    }

    case "macro": {
      const local = findMacroLine(lines, target.name);
      if (local) return { location: { docName: null, line: local } };
      const queue = [...ctx.includes, ...(ctx.isClass ? IMPLICIT_CLASS_INCLUDES : [])];
      const visited = new Set<string>();
      while (queue.length > 0 && visited.size < MAX_DOCUMENTS) {
        const name = queue.shift()!;
        if (visited.has(name.toLowerCase())) continue;
        visited.add(name.toLowerCase());
        const docName = `${name}.inc`;
        const content = await host.fetchDocument(docName);
        if (content === null) continue;
        const incLines = content.split("\n");
        const line = findMacroLine(incLines, target.name);
        if (line) return { location: { docName, line, content } };
        queue.push(...buildDocContext(incLines).includes);
      }
      return { error: `Macro "$$$${target.name}" não encontrada nos includes.` };
    }
  }
}
