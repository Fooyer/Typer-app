import { describe, expect, it } from "vitest";
import {
  formatCompileStatus,
  formatCursor,
  resolveStatusContext,
  type CompileStatus,
} from "./statusBar";

describe("formatCursor", () => {
  it("returns null without a position", () => {
    expect(formatCursor(null)).toBeNull();
  });
  it("shows line and column", () => {
    expect(formatCursor({ line: 3, column: 14, selectionLength: 0 })).toBe("Ln 3, Col 14");
  });
  it("appends the selection length", () => {
    expect(formatCursor({ line: 1, column: 1, selectionLength: 12 })).toBe(
      "Ln 1, Col 1 (12 selecionados)",
    );
    expect(formatCursor({ line: 1, column: 1, selectionLength: 1 })).toBe(
      "Ln 1, Col 1 (1 selecionado)",
    );
  });
});

describe("formatCompileStatus", () => {
  const at = new Date(2026, 0, 5, 14, 32, 10);
  const ok: CompileStatus = { docName: "A.B.cls", ok: true, at };
  it("returns null without a status", () => {
    expect(formatCompileStatus(null, at)).toBeNull();
  });
  it("shows 'agora' within the first minute", () => {
    const r = formatCompileStatus(ok, new Date(2026, 0, 5, 14, 32, 40))!;
    expect(r.tone).toBe("ok");
    expect(r.label).toBe("Compilado agora");
  });
  it("shows the clock time afterwards", () => {
    const r = formatCompileStatus(ok, new Date(2026, 0, 5, 15, 0, 0))!;
    expect(r.label).toBe("Compilado 14:32");
    expect(r.title).toContain("A.B.cls");
  });
  it("pads minutes", () => {
    const r = formatCompileStatus(
      { ...ok, at: new Date(2026, 0, 5, 9, 5) },
      new Date(2026, 0, 5, 10, 0),
    )!;
    expect(r.label).toBe("Compilado 09:05");
  });
  it("shows failure with error count", () => {
    const r = formatCompileStatus({ docName: "X.cls", ok: false, at, errors: 3 }, at)!;
    expect(r.tone).toBe("error");
    expect(r.label).toBe("Falha ao compilar (3)");
  });
  it("omits the count when unknown or zero", () => {
    expect(formatCompileStatus({ docName: "X.cls", ok: false, at }, at)!.label).toBe(
      "Falha ao compilar",
    );
    expect(formatCompileStatus({ docName: "X.cls", ok: false, at, errors: 0 }, at)!.label).toBe(
      "Falha ao compilar",
    );
  });
});

describe("resolveStatusContext", () => {
  const panel = { connectionId: "c1", connectionName: "Dev", namespace: "USER", namespaces: [] };
  it("returns null with nothing", () => {
    expect(resolveStatusContext(null, null)).toBeNull();
  });
  it("uses the panel when the tab has no connection", () => {
    expect(resolveStatusContext({}, panel)).toEqual({
      connectionId: "c1",
      connectionName: "Dev",
      namespace: "USER",
    });
  });
  it("prefers the tab namespace, with the panel name when the connection matches", () => {
    expect(resolveStatusContext({ connectionId: "c1", namespace: "APP" }, panel)).toEqual({
      connectionId: "c1",
      connectionName: "Dev",
      namespace: "APP",
    });
  });
  it("drops the name when the tab belongs to another connection", () => {
    expect(resolveStatusContext({ connectionId: "c2", namespace: "APP" }, panel)).toEqual({
      connectionId: "c2",
      connectionName: null,
      namespace: "APP",
    });
  });
  it("works with a tab context and no panel", () => {
    expect(resolveStatusContext({ connectionId: "c2", namespace: "APP" }, null)).toEqual({
      connectionId: "c2",
      connectionName: null,
      namespace: "APP",
    });
  });
});
