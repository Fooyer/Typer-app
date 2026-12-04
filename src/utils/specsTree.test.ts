import { describe, expect, it } from "vitest";
import type { SpecFileEntry } from "../platform/types";
import {
  TEMPLATE_MARKER,
  groupSpecs,
  isTemplateUnfilled,
  needsProjectSpecs,
  buildProjectSpecsPrompt,
} from "./specsTree";

const e = (relPath: string, modifiedAt = 0): SpecFileEntry => ({
  name: relPath.split("/").pop() ?? relPath,
  relPath,
  path: `/abs/${relPath}`,
  modifiedAt,
});

describe("groupSpecs", () => {
  it("splits project, features and other", () => {
    const g = groupSpecs([
      e("notas.md"),
      e("projeto/arquitetura.md"),
      e("funcionalidades/001-login/spec.md"),
    ]);
    expect(g.project.map((f) => f.relPath)).toEqual(["projeto/arquitetura.md"]);
    expect(g.features).toHaveLength(1);
    expect(g.other.map((f) => f.relPath)).toEqual(["notas.md"]);
  });

  it("orders project files with known names first", () => {
    const g = groupSpecs([
      e("projeto/zeta.md"),
      e("projeto/arquitetura.md"),
      e("projeto/constituicao.md"),
      e("projeto/visao-geral.md"),
      e("projeto/alfa.md"),
    ]);
    expect(g.project.map((f) => f.name)).toEqual([
      "constituicao.md",
      "visao-geral.md",
      "arquitetura.md",
      "alfa.md",
      "zeta.md",
    ]);
  });

  it("sorts features by folder and builds labels", () => {
    const g = groupSpecs([
      e("funcionalidades/002-cadastro-de-usuario/spec.md"),
      e("funcionalidades/001-login/spec.md"),
      e("funcionalidades/rascunho/spec.md"),
    ]);
    expect(g.features.map((f) => f.folder)).toEqual([
      "001-login",
      "002-cadastro-de-usuario",
      "rascunho",
    ]);
    expect(g.features.map((f) => f.label)).toEqual([
      "001 · login",
      "002 · cadastro de usuario",
      "rascunho",
    ]);
  });

  it("orders feature files in fixed order then alphabetically", () => {
    const g = groupSpecs(
      ["notas", "extra", "tarefas", "plano", "testes", "spec", "abc"].map((n) =>
        e(`funcionalidades/001-x/${n}.md`),
      ),
    );
    expect(g.features[0].files.map((f) => f.name)).toEqual([
      "spec.md",
      "testes.md",
      "plano.md",
      "tarefas.md",
      "notas.md",
      "abc.md",
      "extra.md",
    ]);
  });

  it("handles backslash paths and empty input", () => {
    expect(groupSpecs([])).toEqual({ project: [], features: [], other: [] });
    const g = groupSpecs([e("projeto\\visao-geral.md")]);
    expect(g.project).toHaveLength(1);
  });
});

describe("isTemplateUnfilled", () => {
  it("detects marker as first non-empty line", () => {
    expect(isTemplateUnfilled(`${TEMPLATE_MARKER}\n# x`)).toBe(true);
    expect(isTemplateUnfilled(`﻿\n  \n  ${TEMPLATE_MARKER}  \r\n# x`)).toBe(true);
  });
  it("false when filled or marker not first", () => {
    expect(isTemplateUnfilled("# x\n" + TEMPLATE_MARKER)).toBe(false);
    expect(isTemplateUnfilled("")).toBe(false);
  });
});

describe("needsProjectSpecs", () => {
  it("true when there are no project files", () => {
    expect(needsProjectSpecs([])).toBe(true);
  });
  it("true when any is unfilled", () => {
    expect(
      needsProjectSpecs([
        { relPath: "projeto/a.md", content: "# ok" },
        { relPath: "projeto/b.md", content: `${TEMPLATE_MARKER}\n` },
      ]),
    ).toBe(true);
  });
  it("false when all filled", () => {
    expect(needsProjectSpecs([{ relPath: "projeto/a.md", content: "# ok" }])).toBe(false);
  });
});

describe("buildProjectSpecsPrompt", () => {
  it("mentions namespace, paths, tools and the uncertainty marker", () => {
    const p = buildProjectSpecsPrompt("MEUNS");
    expect(p).toContain("MEUNS");
    expect(p).toContain("projeto/visao-geral.md");
    expect(p).toContain("projeto/arquitetura.md");
    expect(p).toContain("projeto/constituicao.md");
    expect(p).toContain("(a confirmar)");
    expect(p).toContain("iris_list_documents");
    expect(p).toContain("specs_write");
    expect(p).toContain(TEMPLATE_MARKER);
  });
});
