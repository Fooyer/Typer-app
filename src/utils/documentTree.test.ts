import { describe, expect, it } from "vitest";
import type { AtelierDocNameEntry } from "../platform/types";
import {
  buildDocumentTree,
  canReparent,
  collectClassFiles,
  collectFiles,
  docParentPath,
  nodeKey,
  parentPath,
  rehomeDocName,
  splitSegments,
  type TreeFolder,
  type TreeNode,
} from "./documentTree";

const docs = (...names: string[]) => names.map((name) => ({ name }) as AtelierDocNameEntry);

describe("splitSegments", () => {
  it("splits class names by dots keeping the .cls on the last segment", () => {
    expect(splitSegments("Demo.Utils.Helper.cls")).toEqual(["Demo", "Utils", "Helper.cls"]);
    expect(splitSegments("Top.CLS")).toEqual(["Top.cls"]);
  });

  it("splits CSP paths by slash", () => {
    expect(splitSegments("csp/app/index.csp")).toEqual(["csp", "app", "index.csp"]);
  });

  it("keeps routines flat", () => {
    expect(splitSegments("My.Routine.mac")).toEqual(["My.Routine.mac"]);
    expect(splitSegments("Defs.inc")).toEqual(["Defs.inc"]);
  });
});

describe("buildDocumentTree", () => {
  it("nests classes into package folders, merging shared packages", () => {
    const tree = buildDocumentTree(docs("Demo.A.cls", "Demo.Sub.B.cls", "Demo.Sub.C.cls"));
    expect(tree).toHaveLength(1);
    const demo = tree[0] as TreeFolder;
    expect(demo).toMatchObject({ type: "folder", name: "Demo", path: "Demo" });
    const sub = demo.children.find((c) => c.name === "Sub") as TreeFolder;
    expect(sub.path).toBe("Demo.Sub");
    expect(sub.children.map((c) => c.name)).toEqual(["B.cls", "C.cls"]);
  });

  it("sorts folders before files, then alphabetically", () => {
    const tree = buildDocumentTree(docs("Zeta.cls", "Alpha.cls", "Pkg.X.cls", "Routine.mac"));
    expect(tree.map((n) => `${n.type}:${n.name}`)).toEqual([
      "folder:Pkg",
      "file:Alpha.cls",
      "file:Routine.mac",
      "file:Zeta.cls",
    ]);
  });

  it("keeps the original doc name on file nodes", () => {
    const tree = buildDocumentTree(docs("csp/app/index.csp"));
    const csp = tree[0] as TreeFolder;
    const app = csp.children[0] as TreeFolder;
    expect(app.path).toBe("csp.app");
    expect(app.children[0]).toEqual({ type: "file", name: "index.csp", docName: "csp/app/index.csp" });
  });

  it("returns an empty tree for no docs", () => {
    expect(buildDocumentTree([])).toEqual([]);
  });
});

describe("nodeKey / collect helpers", () => {
  const tree = buildDocumentTree(docs("A.B.One.cls", "A.Two.cls", "R.mac"));

  it("builds distinct keys for files and folders", () => {
    const folder = tree[0];
    const file = tree[1];
    expect(nodeKey(folder)).toBe("d:A");
    expect(nodeKey(file)).toBe("f:R.mac");
  });

  it("collectClassFiles returns only .cls files recursively", () => {
    expect(
      collectClassFiles(tree)
        .map((f) => f.docName)
        .sort(),
    ).toEqual(["A.B.One.cls", "A.Two.cls"]);
  });

  it("collectFiles gathers all leaves of a node", () => {
    expect(collectFiles(tree[0]).map((f) => f.docName).sort()).toEqual(["A.B.One.cls", "A.Two.cls"]);
    const single: TreeNode = { type: "file", name: "R.mac", docName: "R.mac" };
    expect(collectFiles(single)).toEqual([single]);
  });
});

describe("canReparent", () => {
  it("allows folders, classes and slash paths but not flat routines", () => {
    expect(canReparent({ type: "folder", name: "A", path: "A", children: [] })).toBe(true);
    expect(canReparent({ type: "file", name: "X.cls", docName: "A.X.cls" })).toBe(true);
    expect(canReparent({ type: "file", name: "i.csp", docName: "csp/i.csp" })).toBe(true);
    expect(canReparent({ type: "file", name: "R.mac", docName: "R.mac" })).toBe(false);
  });
});

describe("path helpers", () => {
  it("docParentPath returns the dot-joined containing folder", () => {
    expect(docParentPath("A.B.C.cls")).toBe("A.B");
    expect(docParentPath("csp/app/i.csp")).toBe("csp.app");
    expect(docParentPath("R.mac")).toBe("");
  });

  it("parentPath drops the last segment", () => {
    expect(parentPath("A.B.C")).toBe("A.B");
    expect(parentPath("A")).toBe("");
    expect(parentPath("")).toBe("");
  });
});

describe("rehomeDocName", () => {
  it("swaps a package prefix for classes", () => {
    expect(rehomeDocName("Old.Sub.X.cls", "Old", "New")).toBe("New.Sub.X.cls");
    expect(rehomeDocName("Old.Sub.X.cls", "Old.Sub", "Other.Deep")).toBe("Other.Deep.X.cls");
  });

  it("moves to the root with an empty new prefix", () => {
    expect(rehomeDocName("Old.X.cls", "Old", "")).toBe("X.cls");
  });

  it("moves from the root with an empty old prefix", () => {
    expect(rehomeDocName("X.cls", "", "Pkg")).toBe("Pkg.X.cls");
  });

  it("uses slash separators for CSP paths", () => {
    expect(rehomeDocName("csp/app/i.csp", "csp.app", "csp.other")).toBe("csp/other/i.csp");
  });
});
