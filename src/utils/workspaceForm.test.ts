import { describe, expect, it } from "vitest";
import { defaultNamespace, rootDescription, validateNewRoot, validateWorkspaceName } from "./workspaceForm";
import type { Workspace } from "./workspaces";

const ws = (id: string, name: string, roots: Workspace["roots"] = []): Workspace => ({ id, name, roots });

describe("validateWorkspaceName", () => {
  const all = [ws("a", "Padrão"), ws("b", "Projeto X")];
  it("rejects blank names", () => {
    expect(validateWorkspaceName("   ", all)).toBe("Informe um nome");
  });
  it("rejects duplicates, ignoring case and whitespace", () => {
    expect(validateWorkspaceName(" projeto x ", all)).toBe("Já existe um workspace com esse nome");
  });
  it("allows keeping the name of the workspace being renamed", () => {
    expect(validateWorkspaceName("Projeto X", all, "b")).toBeNull();
  });
  it("accepts a new name", () => {
    expect(validateWorkspaceName("Novo", all)).toBeNull();
  });
});

describe("validateNewRoot", () => {
  const roots = [{ id: "r1", connectionId: "c1", namespace: "USER" }];
  it("requires connection and namespace", () => {
    expect(validateNewRoot(roots, "", "USER")).toBe("Escolha uma conexão");
    expect(validateNewRoot(roots, "c1", "")).toBe("Escolha um namespace");
  });
  it("flags duplicates", () => {
    expect(validateNewRoot(roots, "c1", "USER")).toBe("Já existe no workspace");
  });
  it("accepts a different namespace or connection", () => {
    expect(validateNewRoot(roots, "c1", "SAMPLES")).toBeNull();
    expect(validateNewRoot(roots, "c2", "USER")).toBeNull();
  });
});

describe("defaultNamespace", () => {
  it("prefers the connection namespace when listed", () => {
    expect(defaultNamespace("USER", ["%SYS", "USER"])).toBe("USER");
  });
  it("falls back to the first namespace", () => {
    expect(defaultNamespace("GONE", ["A", "B"])).toBe("A");
    expect(defaultNamespace(undefined, ["A"])).toBe("A");
  });
  it("returns empty when nothing is available", () => {
    expect(defaultNamespace("USER", [])).toBe("");
  });
});

describe("rootDescription", () => {
  it("joins connection name and namespace", () => {
    expect(rootDescription("Dev", "USER")).toBe("Dev · USER");
  });
  it("marks a missing connection", () => {
    expect(rootDescription(undefined, "USER")).toBe("Conexão removida · USER");
  });
});
