import { describe, expect, it } from "vitest";
import {
  canCompareDocument,
  compareCandidates,
  diffTabId,
  diffTabTitle,
  isCodeDocument,
  isDocumentNotFound,
} from "./compareRoots";

const dev = { id: "r1", connectionId: "c1", namespace: "USER" };
const prod = { id: "r2", connectionId: "c2", namespace: "USER" };
const other = { id: "r3", connectionId: "c1", namespace: "APP" };
const dup = { id: "r4", connectionId: "c1", namespace: "USER" };

describe("compareCandidates", () => {
  it("excludes the document's own root (and duplicates of it)", () => {
    expect(compareCandidates([dev, prod, other, dup], { connectionId: "c1", namespace: "USER" })).toEqual([
      prod,
      other,
    ]);
  });
  it("keeps every root when the source is not in the workspace", () => {
    expect(compareCandidates([dev, prod], { connectionId: "x", namespace: "Y" })).toEqual([dev, prod]);
  });
});

describe("isCodeDocument", () => {
  it("accepts ObjectScript source documents", () => {
    for (const n of ["A.B.cls", "x.MAC", "y.inc", "z.int"]) expect(isCodeDocument(n)).toBe(true);
  });
  it("rejects other files and empty names", () => {
    for (const n of ["a.csp", "img.png", "readme", "", undefined]) expect(isCodeDocument(n)).toBe(false);
  });
});

describe("canCompareDocument", () => {
  it("needs a code document and at least one other root", () => {
    const src = { connectionId: "c1", namespace: "USER", docName: "A.cls" };
    expect(canCompareDocument(src, [dev, prod])).toBe(true);
    expect(canCompareDocument(src, [dev])).toBe(false);
    expect(canCompareDocument(src, [dev, dup])).toBe(false);
    expect(canCompareDocument({ ...src, docName: "a.csp" }, [dev, prod])).toBe(false);
    expect(canCompareDocument({ ...src, docName: undefined }, [dev, prod])).toBe(false);
  });
});

describe("diff tab title and id", () => {
  it("builds 'doc ↔ label'", () => {
    expect(diffTabTitle("User.Foo.cls", "PROD")).toBe("User.Foo.cls ↔ PROD");
  });
  it("is stable per document and root pair", () => {
    const a = diffTabId("A.cls", { connectionId: "c1", namespace: "USER" }, { connectionId: "c2", namespace: "USER" });
    const b = diffTabId("A.cls", { connectionId: "c1", namespace: "USER" }, { connectionId: "c2", namespace: "USER" });
    const c = diffTabId("A.cls", { connectionId: "c1", namespace: "USER" }, { connectionId: "c2", namespace: "APP" });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe("isDocumentNotFound", () => {
  it("recognises missing-document errors", () => {
    expect(isDocumentNotFound(new Error("ERROR #16005: Document 'A.cls' does not exist"))).toBe(true);
    expect(isDocumentNotFound("Servidor não encontrado (404): verifique host")).toBe(true);
    expect(isDocumentNotFound({ message: "Document not found" })).toBe(true);
  });
  it("does not misclassify other errors", () => {
    expect(isDocumentNotFound(new Error("Autenticação falhou: usuário ou senha incorretos."))).toBe(false);
    expect(isDocumentNotFound(new Error("timeout"))).toBe(false);
    expect(isDocumentNotFound(undefined)).toBe(false);
  });
});
