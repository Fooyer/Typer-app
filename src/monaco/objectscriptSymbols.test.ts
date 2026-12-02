import { describe, expect, it } from "vitest";
import { computeObjectScriptFoldingRanges, parseObjectScriptSymbols } from "./objectscriptSymbols";

const find = (syms: ReturnType<typeof parseObjectScriptSymbols>, name: string) => {
  const s = syms.find((x) => x.name === name);
  if (!s) throw new Error(`missing symbol ${name}`);
  return s;
};

describe("parseObjectScriptSymbols (class)", () => {
  const src = [
    "/// A demo class", // 1
    "Class Demo.Person Extends %Persistent", // 2
    "{", // 3
    "", // 4
    "/// Name doc", // 5
    "Property Name As %String(MAXLEN = 50);", // 6
    "", // 7
    "Parameter VERSION = 1;", // 8
    "", // 9
    "/// Does things", // 10
    "ClassMethod Run(a As %String,", // 11
    "  b As %Integer = 1) As %Status", // 12
    "{", // 13
    '  Set x = "}"', // 14
    "  // }", // 15
    "  If x { Write 1 }", // 16
    '  Set y = "a""}b"', // 17
    "  Quit $$$OK", // 18
    "}", // 19
    "", // 20
    "Method Short() { Quit 1 }", // 21
    "", // 22
    "XData Cfg [ MimeType = application/json ]", // 23
    "{", // 24
    '{"a": {"b": 1}}', // 25
    "}", // 26
    "", // 27
    "Storage Default", // 28
    "{", // 29
    '<Data name="X">', // 30
    "</Data>", // 31
    "}", // 32
    "", // 33
    "}", // 34
  ];
  const syms = parseObjectScriptSymbols(src);

  it("puts the class first with the header name selected", () => {
    expect(syms[0]).toMatchObject({ name: "Demo.Person", kind: "class", startLine: 2 });
    expect(syms[0].selectionLine).toBe(2);
    expect(src[1].slice(syms[0].selectionStartColumn - 1, syms[0].selectionEndColumn - 1)).toBe("Demo.Person");
  });

  it("handles single-line property and parameter", () => {
    expect(find(syms, "Name")).toMatchObject({
      kind: "property",
      startLine: 6,
      endLine: 6,
      detail: "As %String(MAXLEN = 50)",
    });
    expect(find(syms, "VERSION")).toMatchObject({ kind: "parameter", startLine: 8, endLine: 8, detail: "= 1" });
  });

  it("finds the closing brace of a multi-line signature with brace on next line", () => {
    const m = find(syms, "Run");
    expect(m).toMatchObject({ kind: "classmethod", startLine: 11, endLine: 19 });
    expect(m.detail).toBe("(a As %String, b As %Integer = 1) As %Status");
  });

  it("handles one-line method bodies", () => {
    expect(find(syms, "Short")).toMatchObject({ kind: "method", startLine: 21, endLine: 21 });
  });

  it("handles XData with JSON braces and Storage blocks", () => {
    expect(find(syms, "Cfg")).toMatchObject({ kind: "xdata", startLine: 23, endLine: 26 });
    expect(find(syms, "Default")).toMatchObject({ kind: "storage", startLine: 28, endLine: 32 });
  });

  it("is case-insensitive for keywords", () => {
    const r = parseObjectScriptSymbols(["Class A.B", "{", "classmethod Go() { Quit }", "PROPERTY P;", "}"]);
    expect(r.map((s) => s.kind)).toEqual(["class", "classmethod", "property"]);
  });
});

describe("parseObjectScriptSymbols (routine)", () => {
  it("returns labels with ranges up to the next label", () => {
    const r = parseObjectScriptSymbols([
      "ROUTINE Foo [Type=MAC]", // 1
      "#include %occInclude", // 2
      "; comment", // 3
      "Main", // 4
      "  Do ..%Init(1,2)", // 5
      "  Quit", // 6
      "%Init(a,b)", // 7
      "  Quit", // 8
    ]);
    expect(r.map((s) => [s.name, s.kind, s.startLine, s.endLine])).toEqual([
      ["Main", "label", 4, 6],
      ["%Init", "label", 7, 8],
    ]);
    expect(r[1].detail).toBe("(a,b)");
  });
});

describe("computeObjectScriptFoldingRanges", () => {
  it("folds member bodies, /// runs and block comments", () => {
    const ranges = computeObjectScriptFoldingRanges([
      "Class A.B", // 1
      "{", // 2
      "/// one", // 3
      "/// two", // 4
      "Method M()", // 5
      "{", // 6
      "  /* a", // 7
      "  b */", // 8
      "  Quit", // 9
      "}", // 10
      "/// lonely", // 11
      "Property P;", // 12
      "}", // 13
    ]);
    expect(ranges).toContainEqual({ start: 3, end: 4, kind: "comment" });
    expect(ranges).toContainEqual({ start: 5, end: 10 });
    expect(ranges).toContainEqual({ start: 7, end: 8, kind: "comment" });
    expect(ranges.some((r) => r.start === 11)).toBe(false);
    expect(ranges.every((r) => r.end > r.start)).toBe(true);
  });
});

describe("computeObjectScriptFoldingRanges (nested blocks)", () => {
  it("folds If/For blocks inside a method, keeping the closing brace visible", () => {
    const ranges = computeObjectScriptFoldingRanges([
      "Method M()", // 1
      "{", // 2
      "  If x {", // 3
      '    Write "}"', // 4
      "    Set y = 1", // 5
      "  }", // 6
      "  Quit", // 7
      "}", // 8
    ]);
    expect(ranges).toContainEqual({ start: 3, end: 5 });
    expect(ranges).toContainEqual({ start: 1, end: 8 });
  });
});
