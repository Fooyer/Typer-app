import { describe, expect, it } from "vitest";
import { parseUdlClass } from "./udlClass";
import {
  CATEGORIES,
  applyKeywordEdit,
  categoryForKind,
  formatKeywordValue,
  keywordsFor,
  keywordRows,
} from "./classKeywords";

const SRC = `Class My.A Extends %Persistent [ Abstract, Not ProcedureBlock ]
{

Property Name As %String(MAXLEN = 50) [ Required, SqlFieldName = "Full Name", Foo = 3 ];

Property Age As %Integer;

Index NameIdx On Name [ Type = bitmap, Unique = 0 ];

}
`;

describe("catalog", () => {
  it("exposes the Studio categories", () => {
    expect(CATEGORIES).toEqual([
      "Class",
      "ForeignKey",
      "Index",
      "Method",
      "Parameter",
      "Projection",
      "Property",
      "Query",
      "Trigger",
      "Storage",
      "XData",
    ]);
  });

  it("has well-formed entries for every category", () => {
    for (const c of CATEGORIES) {
      const list = keywordsFor(c);
      expect(list.length).toBeGreaterThan(0);
      const names = new Set<string>();
      for (const k of list) {
        expect(k.description.length).toBeGreaterThan(5);
        expect(names.has(k.name)).toBe(false);
        names.add(k.name);
        if (k.type === "enum") expect(k.values?.length).toBeGreaterThan(0);
      }
    }
  });

  it("covers well-known keywords", () => {
    const has = (c: Parameters<typeof keywordsFor>[0], n: string) => keywordsFor(c).some((k) => k.name === n);
    expect(has("Class", "ClassType")).toBe(true);
    expect(has("Property", "SqlComputeCode")).toBe(true);
    expect(has("Method", "CodeMode")).toBe(true);
    expect(has("Index", "IdKey")).toBe(true);
    expect(has("Trigger", "Event")).toBe(true);
    expect(has("Storage", "DataLocation")).toBe(true);
    expect(keywordsFor("Index").find((k) => k.name === "Type")!.values).toContain("bitmap");
  });

  it("maps member kinds to categories", () => {
    expect(categoryForKind("Relationship")).toBe("Property");
    expect(categoryForKind("ClassMethod")).toBe("Method");
    expect(categoryForKind("ClientMethod")).toBe("Method");
    expect(categoryForKind("Storage")).toBe("Storage");
  });
});

describe("keywordRows", () => {
  const info = parseUdlClass(SRC);
  const name = info.members[0];

  it("lists every catalog keyword plus unknown ones", () => {
    const rows = keywordRows("Property", name.keywords);
    expect(rows.length).toBe(keywordsFor("Property").length + 1);
    expect(rows.find((r) => r.name === "Foo")).toMatchObject({ known: false, value: "3" });
  });

  it("flags show True, valued keywords show unquoted value, absent show default", () => {
    const rows = keywordRows("Property", name.keywords);
    expect(rows.find((r) => r.name === "Required")).toMatchObject({ value: "True", present: true });
    expect(rows.find((r) => r.name === "SqlFieldName")!.value).toBe("Full Name");
    expect(rows.find((r) => r.name === "Private")).toMatchObject({ value: "False", present: false });
  });

  it("reads Not X as False and keeps order stable", () => {
    const rows = keywordRows("Class", info.keywords);
    expect(rows.find((r) => r.name === "Abstract")!.value).toBe("True");
    expect(rows.find((r) => r.name === "ProcedureBlock")!.value).toBe("False");
    expect(rows.map((r) => r.name).slice(0, 3)).toEqual(keywordsFor("Class").slice(0, 3).map((k) => k.name));
  });

  it("reads explicit 0/1 boolean values", () => {
    const idx = info.members[2];
    expect(keywordRows("Index", idx.keywords).find((r) => r.name === "Unique")!.value).toBe("False");
    expect(keywordRows("Index", idx.keywords).find((r) => r.name === "Type")!.value).toBe("bitmap");
  });
});

describe("formatKeywordValue", () => {
  it("keeps numbers, words, braces, lists and quoted strings", () => {
    expect(formatKeywordValue("50")).toBe("50");
    expect(formatKeywordValue("cascade")).toBe("cascade");
    expect(formatKeywordValue("{ Set x = 1, y = 2 }")).toBe("{ Set x = 1, y = 2 }");
    expect(formatKeywordValue("(A, B)")).toBe("(A, B)");
    expect(formatKeywordValue('"already"')).toBe('"already"');
    expect(formatKeywordValue("My.Class")).toBe("My.Class");
  });
  it("quotes values with spaces, commas or special characters", () => {
    expect(formatKeywordValue("Full Name")).toBe('"Full Name"');
    expect(formatKeywordValue("a,b")).toBe('"a,b"');
    expect(formatKeywordValue('say "hi"')).toBe('"say ""hi"""');
  });
});

describe("applyKeywordEdit", () => {
  it("adds a flag for True and removes for False", () => {
    let kw = applyKeywordEdit("Property", [], "Required", "True");
    expect(kw).toEqual([{ name: "Required" }]);
    kw = applyKeywordEdit("Property", kw, "Required", "False");
    expect(kw).toEqual([]);
  });

  it("uses Not X only when the default is True", () => {
    let kw = applyKeywordEdit("Class", [], "ProcedureBlock", "False");
    expect(kw).toEqual([{ name: "Not ProcedureBlock" }]);
    kw = applyKeywordEdit("Class", kw, "ProcedureBlock", "True");
    expect(kw).toEqual([]);
  });

  it("writes strings with quoting and edits in place", () => {
    const start = [{ name: "Required" }, { name: "SqlFieldName", value: "Old" }, { name: "Private" }];
    const kw = applyKeywordEdit("Property", start, "SqlFieldName", "Full Name");
    expect(kw).toEqual([{ name: "Required" }, { name: "SqlFieldName", value: '"Full Name"' }, { name: "Private" }]);
  });

  it("removes a valued keyword when cleared or set to the default", () => {
    const start = [{ name: "SqlFieldName", value: "X" }];
    expect(applyKeywordEdit("Property", start, "SqlFieldName", "")).toEqual([]);
  });

  it("writes enums and treats unknown keywords as strings", () => {
    expect(applyKeywordEdit("Index", [], "Type", "bitmap")).toEqual([{ name: "Type", value: "bitmap" }]);
    expect(applyKeywordEdit("Index", [], "Zzz", "a b")).toEqual([{ name: "Zzz", value: '"a b"' }]);
  });

  it("is case-insensitive on names", () => {
    expect(applyKeywordEdit("Property", [{ name: "required" }], "Required", "False")).toEqual([]);
  });
});
