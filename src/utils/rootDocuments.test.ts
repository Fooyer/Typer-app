import { describe, expect, it } from "vitest";
import {
  buildRehomePairs,
  classDocNames,
  classIndexNames,
  rewriteClassDeclaration,
} from "./rootDocuments";
import { buildDocumentTree } from "./documentTree";

const docs = [
  { name: "Demo.Utils.Helper.cls", cat: "CLS" },
  { name: "Demo.Main.CLS", cat: "CLS" },
  { name: "Demo.Utils.Notes.md", cat: "OTH" },
];

describe("classDocNames / classIndexNames", () => {
  it("keeps only .cls documents, case-insensitively", () => {
    expect(classDocNames(docs)).toEqual(["Demo.Utils.Helper.cls", "Demo.Main.CLS"]);
  });

  it("strips the .cls extension for the class index", () => {
    expect(classIndexNames(docs)).toEqual(["Demo.Utils.Helper", "Demo.Main"]);
  });
});

describe("rewriteClassDeclaration", () => {
  it("renames the class in the declaration line of a .cls document", () => {
    const lines = ["/// doc", "Class Demo.Old Extends %RegisteredObject", "{", "}"];
    expect(rewriteClassDeclaration(lines, "Demo.Old.cls", "Other.New.cls")).toEqual([
      "/// doc",
      "Class Other.New Extends %RegisteredObject",
      "{",
      "}",
    ]);
  });

  it("does not mutate the input and leaves non-class documents alone", () => {
    const lines = ["Class A.B {", "}"];
    rewriteClassDeclaration(lines, "A.B.cls", "A.C.cls");
    expect(lines[0]).toBe("Class A.B {");
    const notes = ["Class A.B"];
    expect(rewriteClassDeclaration(notes, "a/b.md", "a/c.md")).toBe(notes);
  });

  it("returns the lines unchanged when there is no declaration", () => {
    const lines = ["// nothing"];
    expect(rewriteClassDeclaration(lines, "A.B.cls", "A.C.cls")).toBe(lines);
  });

  it("escapes regex characters in the old name", () => {
    const lines = ["Class A.B Extends X"];
    expect(rewriteClassDeclaration(lines, "A.B.cls", "A.C.cls")[0]).toBe("Class A.C Extends X");
  });
});

describe("buildRehomePairs", () => {
  it("pairs every file under a folder with its re-homed doc name", () => {
    const tree = buildDocumentTree([
      { name: "Demo.Utils.Helper.cls", cat: "CLS" },
      { name: "Demo.Utils.Other.cls", cat: "CLS" },
    ]);
    const demo = tree[0];
    expect(buildRehomePairs(demo, "Demo", "App")).toEqual([
      { oldDocName: "Demo.Utils.Helper.cls", newDocName: "App.Utils.Helper.cls" },
      { oldDocName: "Demo.Utils.Other.cls", newDocName: "App.Utils.Other.cls" },
    ]);
  });
});
