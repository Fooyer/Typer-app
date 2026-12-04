import type { SpecFileEntry } from "../platform/types";

export const TEMPLATE_MARKER = "<!-- typer:modelo -->";

export interface SpecFeatureGroup {
  folder: string;
  label: string;
  files: SpecFileEntry[];
}

export interface GroupedSpecs {
  project: SpecFileEntry[];
  features: SpecFeatureGroup[];
  other: SpecFileEntry[];
}

const PROJECT_ORDER = ["constituicao", "visao-geral", "arquitetura"];
const FEATURE_ORDER = ["spec", "testes", "plano", "tarefas", "notas"];

const baseName = (name: string) => name.replace(/\.md$/i, "").toLowerCase();

function rank(order: string[], name: string): number {
  const i = order.indexOf(baseName(name));
  return i === -1 ? order.length : i;
}

function sortBy(order: string[], files: SpecFileEntry[]): SpecFileEntry[] {
  return [...files].sort(
    (a, b) => rank(order, a.name) - rank(order, b.name) || a.name.localeCompare(b.name),
  );
}

export function featureLabel(folder: string): string {
  const m = /^(\d+)-(.+)$/.exec(folder);
  return m ? `${m[1]} · ${m[2].replace(/-/g, " ")}` : folder;
}

export function groupSpecs(entries: SpecFileEntry[]): GroupedSpecs {
  const project: SpecFileEntry[] = [];
  const other: SpecFileEntry[] = [];
  const byFolder = new Map<string, SpecFileEntry[]>();
  for (const entry of entries) {
    const parts = entry.relPath.replace(/[\\]/g, "/").split("/");
    if (parts[0] === "projeto" && parts.length === 2) {
      project.push(entry);
    } else if (parts[0] === "funcionalidades" && parts.length === 3) {
      const list = byFolder.get(parts[1]) ?? [];
      list.push(entry);
      byFolder.set(parts[1], list);
    } else {
      other.push(entry);
    }
  }
  const features = [...byFolder.keys()]
    .sort((a, b) => a.localeCompare(b))
    .map((folder) => ({
      folder,
      label: featureLabel(folder),
      files: sortBy(FEATURE_ORDER, byFolder.get(folder)!),
    }));
  return { project: sortBy(PROJECT_ORDER, project), features, other };
}

export function isTemplateUnfilled(content: string): boolean {
  const first = content
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .map((l) => l.replace(/﻿/g, "").trim())
    .find((l) => l.length > 0);
  return first === TEMPLATE_MARKER;
}

export function needsProjectSpecs(projectFiles: { relPath: string; content: string }[]): boolean {
  return projectFiles.length === 0 || projectFiles.some((f) => isTemplateUnfilled(f.content));
}

export function buildProjectSpecsPrompt(namespace: string): string {
  return [
    `Leia o projeto do namespace ${namespace} e escreva as specs gerais iniciais.`,
    "",
    "1. Liste os documentos do namespace com `iris_list_documents`.",
    "2. Leia uma amostra representativa de cada pacote relevante (classes principais, classes persistentes, REST/CSP, rotinas de entrada). Não leia tudo.",
    "3. Escreva com `specs_write` os três arquivos, removendo a linha `" + TEMPLATE_MARKER + "`:",
    "   - `projeto/visao-geral.md`",
    "   - `projeto/arquitetura.md`",
    "   - `projeto/constituicao.md`",
    "4. Marque como \"(a confirmar)\" tudo o que você inferir sem ter lido o código que comprova, e cite os documentos que sustentam as afirmações principais.",
    "5. Registre na constituição os padrões de código observados e mantenha a seção \"Definição de pronto\" com a regra de TDD.",
    "6. No final, liste tudo o que ficou \"(a confirmar)\" e pergunte o que devo corrigir.",
  ].join("\n");
}
