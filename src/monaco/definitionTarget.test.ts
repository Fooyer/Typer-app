import { describe, expect, it } from "vitest";
import {
  buildDocContext,
  classCandidates,
  classifyDefinitionTarget,
  findLabelLine,
  findLocalDeclaration,
  findMacroLine,
  findMemberLine,
} from "./definitionTarget";

/** Classifies the reference at the `|` marker of `line` (removed before classifying). */
function at(line: string, docLines: string[] = []) {
  const column = line.indexOf("|") + 1;
  const text = line.replace("|", "");
  const lines = [...docLines, text];
  return classifyDefinitionTarget(lines, lines.length, column);
}

const CLASS_DOC = [
  "Include (MyMacros, %occStatus)",
  "Import (Other.Pkg, Third)",
  "",
  "Class Teste.Router Extends (%CSP.REST, Base)",
  "{",
  "",
  "Parameter VERSION = 1;",
  "",
  "Property Name As %String;",
  "",
  "Property Helper As Teste.Helper;",
  "",
  "ClassMethod Run(pInput As %String, Output pOut) As %Status",
  "{",
  "  Set sc = $$$OK",
  "  New tmp",
  "  For i = 1:1:10 {",
  "    Set tmp = i",
  "  }",
  "  Quit sc",
  "}",
  "",
  "Method Other() As %Status",
  "{",
  "Retry",
  "  Quit ..Run()",
  "}",
  "",
  "}",
];

describe("classifyDefinitionTarget", () => {
  it("..Method() is a method of the current class", () => {
    expect(at("  Do ..Fo|o()")).toEqual({
      kind: "member",
      root: { type: "self" },
      path: [],
      member: "Foo",
      memberKind: "method",
    });
  });

  it("..Property without parens can be any member", () => {
    expect(at("  Set x = ..Na|me")).toMatchObject({ kind: "member", member: "Name", memberKind: "any" });
  });

  it("..Prop.Method() walks the property chain", () => {
    expect(at("  Do ..Helper.Ru|n()")).toEqual({
      kind: "member",
      root: { type: "self" },
      path: ["Helper"],
      member: "Run",
      memberKind: "method",
    });
  });

  it("cursor on the property segment of ..Prop.Method() targets the property", () => {
    expect(at("  Do ..Hel|per.Run()")).toMatchObject({ member: "Helper", path: [], memberKind: "any" });
  });

  it("..#PARAM is a parameter of the current class", () => {
    expect(at("  Write ..#VER|SION")).toEqual({
      kind: "member",
      root: { type: "self" },
      path: [],
      member: "VERSION",
      memberKind: "parameter",
    });
  });

  it("i%Prop / r%Prop are properties of the current class", () => {
    expect(at("  Quit i%Na|me")).toMatchObject({ member: "Name", memberKind: "property" });
    expect(at("  Quit r%Na|me")).toMatchObject({ member: "Name", memberKind: "property" });
  });

  it("##class(X).Method()", () => {
    expect(at("  Do ##class(Pkg.Util).Lo|g(1)")).toEqual({
      kind: "member",
      root: { type: "class", name: "Pkg.Util" },
      path: [],
      member: "Log",
      memberKind: "method",
    });
  });

  it("##class(X).#PARAM", () => {
    expect(at("  W ##class(Pkg.Util).#MA|X")).toMatchObject({
      root: { type: "class", name: "Pkg.Util" },
      member: "MAX",
      memberKind: "parameter",
    });
  });

  it("cursor on the class inside ##class(...) opens the class, short names too", () => {
    expect(at("  Do ##class(Pkg.Ut|il).Log(1)")).toEqual({ kind: "class", name: "Pkg.Util" });
    expect(at("  Do ##class(Ut|il).Log(1)")).toEqual({ kind: "class", name: "Util" });
    expect(at("  Set o = ##class(%Dynamic|Object).%New()")).toEqual({
      kind: "class",
      name: "%DynamicObject",
    });
  });

  it("variable.Method() is a member of the variable's type", () => {
    expect(at("  Do obj.Sa|ve()")).toEqual({
      kind: "member",
      root: { type: "variable", name: "obj" },
      path: [],
      member: "Save",
      memberKind: "method",
    });
    expect(at("  Set x = %request.Da|ta")).toMatchObject({
      root: { type: "variable", name: "%request" },
      member: "Data",
    });
  });

  it("cursor on the variable of variable.Method() goes to its declaration", () => {
    expect(at("  Do ob|j.Save()")).toEqual({ kind: "local", name: "obj" });
  });

  it("$System.Class.Method()", () => {
    expect(at("  If $System.Status.Is|OK(sc) {}")).toEqual({
      kind: "member",
      root: { type: "class", name: "%SYSTEM.Status" },
      path: [],
      member: "IsOK",
      memberKind: "method",
    });
    expect(at("  Do $SYSTEM.Sta|tus.DisplayError(sc)")).toEqual({
      kind: "class",
      name: "%SYSTEM.Status",
    });
  });

  it("class names in declarations: Extends, As, Of, short or dotted", () => {
    expect(at("Class A.B Extends (%Persistent, Ba|se)")).toEqual({ kind: "class", name: "Base" });
    expect(at("Class A.B Extends Ba|se")).toEqual({ kind: "class", name: "Base" });
    expect(at("Property P As list Of Pkg.It|em;")).toEqual({ kind: "class", name: "Pkg.Item" });
    expect(at("Property P As %Str|ing(MAXLEN = 50);")).toEqual({ kind: "class", name: "%String" });
    expect(at("Method M(p As He|lper) As %Status")).toEqual({ kind: "class", name: "Helper" });
    expect(at("Class A.B [ CompileAfter = Pkg.Fi|rst ]")).toEqual({ kind: "class", name: "Pkg.First" });
  });

  it("dotted class name inside a string", () => {
    expect(at('  Set x = $ClassMethod("Pkg.Ut|il", "Log")')).toEqual({ kind: "class", name: "Pkg.Util" });
  });

  it("plain strings are not references", () => {
    expect(at('  Write "hel|lo"')).toBeNull();
  });

  it("$$$Macro", () => {
    expect(at("  Quit $$$O|K")).toEqual({ kind: "macro", name: "OK" });
    expect(at("  $$$ThrowOn|Error(sc)")).toEqual({ kind: "macro", name: "ThrowOnError" });
  });

  it("Include / #include lines open the include file", () => {
    expect(at("Include (MyMa|cros, Other)")).toEqual({ kind: "include", name: "MyMacros" });
    expect(at("#include %occSt|atus")).toEqual({ kind: "include", name: "%occStatus" });
  });

  it("labels and routines", () => {
    expect(at("  Do Lab|el")).toEqual({ kind: "label", label: "Label" });
    expect(at("  Goto Ret|ry")).toEqual({ kind: "label", label: "Retry" });
    expect(at("  Set x = $$Calc|Tax(1)")).toEqual({ kind: "label", label: "CalcTax" });
    expect(at("  Do Lab|el^MyRoutine")).toEqual({ kind: "label", label: "Label", routine: "MyRoutine" });
    expect(at("  Do Label^MyRou|tine")).toEqual({ kind: "label", label: "Label", routine: "MyRoutine" });
    expect(at("  Set x = $$Fn^My.Rou|tine(1)")).toEqual({
      kind: "label",
      label: "Fn",
      routine: "My.Routine",
    });
    expect(at("  Do ^MyRou|tine")).toEqual({ kind: "label", routine: "MyRoutine" });
  });

  it("globals are not routines", () => {
    expect(at("  Set x = ^MyGlo|bal(1)")).toBeNull();
  });

  it("##super() targets the enclosing method in the superclasses", () => {
    const doc = ["Class A.B Extends C.D", "{", "Method %OnNew(p) As %Status", "{"];
    expect(at("  Quit ##su|per(p)", doc)).toEqual({
      kind: "member",
      root: { type: "super" },
      path: [],
      member: "%OnNew",
      memberKind: "method",
    });
  });

  it("a plain identifier in code is a local variable", () => {
    expect(at("  Set y = co|unt + 1")).toEqual({ kind: "local", name: "count" });
  });

  it("command keywords are not references", () => {
    expect(at("  S|et y = 1")).toBeNull();
    expect(at("  Qu|it")).toBeNull();
  });

  it("member declaration names are not references", () => {
    expect(at("ClassMethod Ru|n() As %Status")).toBeNull();
    expect(at("Property Na|me As %String;")).toBeNull();
  });
});

describe("buildDocContext / classCandidates", () => {
  const ctx = buildDocContext(CLASS_DOC);

  it("reads class, package, imports and includes", () => {
    expect(ctx.className).toBe("Teste.Router");
    expect(ctx.packageName).toBe("Teste");
    expect(ctx.imports).toEqual(["Other.Pkg", "Third"]);
    expect(ctx.includes).toEqual(["MyMacros", "%occStatus"]);
  });

  it("dotted names are used as-is", () => {
    expect(classCandidates("Pkg.Util", ctx)).toEqual(["Pkg.Util"]);
  });

  it("%Name is %Library.Name", () => {
    expect(classCandidates("%String", ctx)).toEqual(["%Library.String", "%String"]);
  });

  it("short names try the own package, then imports, then User", () => {
    expect(classCandidates("Helper", ctx)).toEqual([
      "Teste.Helper",
      "Other.Pkg.Helper",
      "Third.Helper",
      "User.Helper",
      "Helper",
    ]);
  });

  it("routines read #include lines", () => {
    expect(buildDocContext(["#include Foo", "  #Include %occInclude", "Main", " q"]).includes).toEqual([
      "Foo",
      "%occInclude",
    ]);
  });
});

describe("findMemberLine", () => {
  const content = CLASS_DOC.join("\n");
  it("finds methods, properties and parameters", () => {
    expect(findMemberLine(content, "Run", "method")).toBe(13);
    expect(findMemberLine(content, "Other", "any")).toBe(23);
    expect(findMemberLine(content, "Name", "property")).toBe(9);
    expect(findMemberLine(content, "VERSION", "parameter")).toBe(7);
    expect(findMemberLine(content, "Name", "any")).toBe(9);
  });

  it("falls back to case-insensitive and to the property behind a Get/Set accessor", () => {
    expect(findMemberLine(content, "run", "method")).toBe(13);
    expect(findMemberLine(content, "NameGet", "method")).toBe(9);
  });

  it("returns null when absent", () => {
    expect(findMemberLine(content, "Nope", "any")).toBeNull();
    expect(findMemberLine(content, "Name", "parameter")).toBeNull();
  });

  it("finds queries, xdata and indexes for any", () => {
    const doc = ["Query ByName(n) As %SQLQuery {}", "XData Routes {}", "Index NameIdx On Name;"].join("\n");
    expect(findMemberLine(doc, "ByName", "method")).toBe(1);
    expect(findMemberLine(doc, "Routes", "any")).toBe(2);
    expect(findMemberLine(doc, "NameIdx", "any")).toBe(3);
  });
});

describe("findLabelLine / findMacroLine / findLocalDeclaration", () => {
  it("finds a label at column 1, preferring the enclosing method", () => {
    const lines = ["Main", " d Sub", " q", "Sub(a,b)", " q"];
    expect(findLabelLine(lines, "Sub")).toBe(4);
    expect(findLabelLine(lines, "Nope")).toBeNull();
    expect(findLabelLine(CLASS_DOC, "Retry", 26)).toBe(25);
  });

  it("finds #define / #def1arg", () => {
    const lines = ["#define Foo 1", "#def1arg Bar(%a) %a", "  #define   Baz(%x) 2"];
    expect(findMacroLine(lines, "Foo")).toBe(1);
    expect(findMacroLine(lines, "Bar")).toBe(2);
    expect(findMacroLine(lines, "Baz")).toBe(3);
    expect(findMacroLine(lines, "Fo")).toBeNull();
  });

  it("finds a formal parameter", () => {
    expect(findLocalDeclaration(CLASS_DOC, 15, "pOut")).toEqual({ line: 13, column: 43 });
  });

  it("finds the first Set / New / For in the enclosing method", () => {
    expect(findLocalDeclaration(CLASS_DOC, 20, "sc")).toEqual({ line: 15, column: 7 });
    expect(findLocalDeclaration(CLASS_DOC, 20, "tmp")).toEqual({ line: 16, column: 7 });
    expect(findLocalDeclaration(CLASS_DOC, 20, "i")).toEqual({ line: 17, column: 7 });
  });

  it("does not leak into other methods", () => {
    expect(findLocalDeclaration(CLASS_DOC, 26, "sc")).toBeNull();
  });

  it("finds a routine label's parameters", () => {
    expect(findLocalDeclaration(["Sub(a,b)", " s c=a", " q c"], 3, "b")).toEqual({ line: 1, column: 7 });
    expect(findLocalDeclaration(["Sub(a,b)", " s c=a", " q c"], 3, "c")).toEqual({ line: 2, column: 4 });
  });
});
