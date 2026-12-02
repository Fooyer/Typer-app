import { describe, expect, it } from "vitest";
import { parseUdlClass, type UdlMember } from "./udlClass";
import {
  applyClassHeaderEdit,
  applyMemberEdit,
  computeClassHeaderEdit,
  computeMemberEdit,
  removeKeyword,
  renderKeywords,
  renderMemberHeader,
  setKeyword,
  toggleKeyword,
} from "./udlEdit";

const SRC = `Class My.A Extends %Persistent
{

/// Doc.
Parameter MAX As INTEGER = 50;

Parameter GREETING = "a ] , b";

/// The name.
Property Name As %String(MAXLEN = 50) [ Required ];

Property Tags As list Of %String;

Relationship Orders As My.Order [ Cardinality = many, Inverse = Customer ];

Index NameIdx On (Name, Id) [ Unique ];

ForeignKey CityFK(CityId) References My.City(Id) [ OnDelete = cascade ];

/// Says hello.
Method Hello(name As %String = "x;y", count As %Integer = 1) As %Status [ Private ]
{
    Set msg = "brace { in string }"
    Quit $$$OK
}

ClassMethod Run() [ Language = objectscript ]
{
    Quit 1
}

Method Abstr() [ Abstract ];

Query ByName(name As %String) As %SQLQuery(CONTAINID = 1) [ SqlProc ]
{
SELECT ID FROM Customer
}

Trigger AfterIns [ Event = INSERT, Time = AFTER ]
{
    Do ##class(A).B()
}

}
`;

function member(text: string, name: string): UdlMember {
  const found = parseUdlClass(text).members.find((m) => m.name === name);
  if (!found) throw new Error(`no member ${name}`);
  return found;
}

function strip(m: UdlMember) {
  const { kind, name, type, typeParams, args, value, on, references, keywords, hasBody } = m;
  return { kind, name, type, typeParams, args, value, on, references, keywords, hasBody };
}

describe("keyword helpers", () => {
  it("sets, replaces, removes and toggles keywords", () => {
    let list = setKeyword([], "Required");
    list = setKeyword(list, "InitialExpression", "0");
    expect(renderKeywords(list)).toBe("[ Required, InitialExpression = 0 ]");
    list = setKeyword(list, "initialexpression", '"a,b"');
    expect(list[1]).toEqual({ name: "InitialExpression", value: '"a,b"' });
    list = toggleKeyword(list, "Required");
    expect(list.map((k) => k.name)).toEqual(["InitialExpression"]);
    list = toggleKeyword(list, "Private");
    expect(list.map((k) => k.name)).toEqual(["InitialExpression", "Private"]);
    expect(removeKeyword(list, "PRIVATE")).toHaveLength(1);
  });

  it("renders no brackets for an empty list", () => {
    expect(renderKeywords([])).toBe("");
  });
});

describe("renderMemberHeader", () => {
  it("round-trips every member with no changes", () => {
    const before = parseUdlClass(SRC).members;
    const after = parseUdlClass(
      before.reduceRight((text, m) => applyMemberEdit(text, m, {}) ?? text, SRC),
    ).members;
    expect(after.map(strip)).toEqual(before.map(strip));
  });

  it("renders each kind in canonical form", () => {
    const m = (name: string) => member(SRC, name);
    expect(renderMemberHeader(m("MAX"), {})).toBe("Parameter MAX As INTEGER = 50");
    expect(renderMemberHeader(m("Name"), {})).toBe("Property Name As %String(MAXLEN = 50) [ Required ]");
    expect(renderMemberHeader(m("Tags"), {})).toBe("Property Tags As list Of %String");
    expect(renderMemberHeader(m("Orders"), {})).toBe(
      "Relationship Orders As My.Order [ Cardinality = many, Inverse = Customer ]",
    );
    expect(renderMemberHeader(m("NameIdx"), {})).toBe("Index NameIdx On (Name, Id) [ Unique ]");
    expect(renderMemberHeader(m("CityFK"), {})).toBe(
      "ForeignKey CityFK(CityId) References My.City(Id) [ OnDelete = cascade ]",
    );
    expect(renderMemberHeader(m("Hello"), {})).toBe(
      'Method Hello(name As %String = "x;y", count As %Integer = 1) As %Status [ Private ]',
    );
    expect(renderMemberHeader(m("Run"), {})).toBe("ClassMethod Run() [ Language = objectscript ]");
    expect(renderMemberHeader(m("ByName"), {})).toBe(
      "Query ByName(name As %String) As %SQLQuery(CONTAINID = 1) [ SqlProc ]",
    );
  });

  it("applies type, value and keyword changes", () => {
    const name = member(SRC, "Name");
    expect(renderMemberHeader(name, { type: "%Integer" })).toBe(
      "Property Name As %Integer [ Required ]",
    );
    expect(renderMemberHeader(name, { keywords: [] })).toBe("Property Name As %String(MAXLEN = 50)");
    expect(renderMemberHeader(name, { type: "" })).toBe("Property Name [ Required ]");
    expect(renderMemberHeader(member(SRC, "MAX"), { value: "99", type: "%Integer" })).toBe(
      "Parameter MAX As %Integer = 99",
    );
    expect(renderMemberHeader(member(SRC, "MAX"), { value: undefined })).toBe("Parameter MAX As INTEGER");
  });
});

describe("applyMemberEdit", () => {
  it("rewrites a statement member and re-parses to the new values", () => {
    const m = member(SRC, "Name");
    const out = applyMemberEdit(SRC, m, {
      type: "%Integer",
      keywords: setKeyword(m.keywords, "InitialExpression", '"a, b"'),
    });
    expect(out).not.toBeNull();
    const re = member(out as string, "Name");
    expect(re.type).toBe("%Integer");
    expect(re.keywords).toEqual([
      { name: "Required" },
      { name: "InitialExpression", value: '"a, b"' },
    ]);
    // Everything outside the header line is untouched.
    expect(out!.split("\n").length).toBe(SRC.split("\n").length);
    expect(out).toContain("/// The name.\nProperty Name As %Integer");
  });

  it("edits a parameter value", () => {
    const out = applyMemberEdit(SRC, member(SRC, "GREETING"), { value: '"hi; there"' }) as string;
    expect(member(out, "GREETING").value).toBe('"hi; there"');
  });

  it("keeps a method body byte-for-byte and the opener", () => {
    const m = member(SRC, "Hello");
    const out = applyMemberEdit(SRC, m, { type: "%Boolean", keywords: [] }) as string;
    const re = member(out, "Hello");
    expect(re.type).toBe("%Boolean");
    expect(re.keywords).toEqual([]);
    expect(re.hasBody).toBe(true);
    expect(out).toContain('Method Hello(name As %String = "x;y", count As %Integer = 1) As %Boolean\n{\n    Set msg = "brace { in string }"\n    Quit $$$OK\n}');
  });

  it("keeps a same-line opener", () => {
    const text = "Class A\n{\n\nMethod M() [ Private ]\n{\n    Quit 1\n}\n\n}\n";
    const out = applyMemberEdit(text, member(text, "M"), { keywords: [] }) as string;
    expect(out).toContain("Method M()\n{\n    Quit 1\n}");
    const text2 = "Class A\n{\n\nMethod M() [ Private ] {\n    Quit 1\n}\n\n}\n";
    const out2 = applyMemberEdit(text2, member(text2, "M"), { keywords: [] }) as string;
    expect(out2).toContain("Method M() {\n    Quit 1\n}");
  });

  it("collapses a multi-line header to one line", () => {
    const text = "Class A\n{\n\nProperty P As %String(\n    MAXLEN = 5\n)\n    [ Required,\n      Private ];\n\n}\n";
    const m = member(text, "P");
    expect(m.headerEndLine - m.startLine).toBe(4);
    const out = applyMemberEdit(text, m, { type: "%Integer" }) as string;
    expect(out).toBe(
      "Class A\n{\n\nProperty P As %Integer [ Required, Private ];\n\n}\n",
    );
  });

  it("preserves CRLF line endings", () => {
    const text = SRC.replace(/\n/g, "\r\n");
    const out = applyMemberEdit(text, member(text, "Tags"), { type: "%Integer" }) as string;
    expect(out.replace(/\r\n/g, "")).not.toContain("\n");
    expect(out.replace(/\r\n/g, "\n")).toBe(SRC.replace("Tags As list Of %String", "Tags As %Integer"));
    const multi = "Class A\r\n{\r\n\r\nProperty P\r\n  As %String;\r\n\r\n}\r\n";
    const o2 = applyMemberEdit(multi, member(multi, "P"), { type: "%Integer" }) as string;
    expect(o2).toBe("Class A\r\n{\r\n\r\nProperty P As %Integer;\r\n\r\n}\r\n");
  });

  it("preserves indentation and a trailing comment after the semicolon", () => {
    const text = "Class A\n{\n    Property P As %String; // note\n}\n";
    const out = applyMemberEdit(text, member(text, "P"), { type: "%Integer" }) as string;
    expect(out).toBe("Class A\n{\n    Property P As %Integer; // note\n}\n");
  });

  it("returns null when the member no longer matches the text", () => {
    const m = member(SRC, "Name");
    expect(applyMemberEdit("Class A\n{\n}\n", m, { type: "x" })).toBeNull();
    expect(computeMemberEdit(SRC, { ...m, startLine: m.startLine + 1 }, {})).toBeNull();
  });

  it("computeMemberEdit reports the replaced line range", () => {
    const m = member(SRC, "Name");
    const edit = computeMemberEdit(SRC, m, { type: "%Integer" });
    expect(edit).toEqual({
      startLine: m.startLine,
      endLine: m.headerEndLine,
      text: "Property Name As %Integer [ Required ];",
    });
  });
});

describe("computeClassHeaderEdit / applyClassHeaderEdit", () => {
  it("adds a keyword group to a bare class header", () => {
    const text = "Class My.A Extends %Persistent\n{\n}\n";
    const out = applyClassHeaderEdit(text, [{ name: "Abstract" }]);
    expect(out).toBe("Class My.A Extends %Persistent [ Abstract ]\n{\n}\n");
  });

  it("replaces and removes keywords, keeping Extends and the brace line", () => {
    const text = "Class My.A Extends (%Persistent, %Populate) [ Abstract ]\n{\n}\n";
    expect(applyClassHeaderEdit(text, [{ name: "Final" }, { name: "SqlTableName", value: "T" }])).toBe(
      "Class My.A Extends (%Persistent, %Populate) [ Final, SqlTableName = T ]\n{\n}\n",
    );
    expect(applyClassHeaderEdit(text, [])).toBe("Class My.A Extends (%Persistent, %Populate)\n{\n}\n");
  });

  it("handles a brace on the same line and CRLF", () => {
    expect(applyClassHeaderEdit("Class A [ Abstract ] {\r\n}\r\n", [{ name: "Final" }])).toBe(
      "Class A [ Final ] {\r\n}\r\n",
    );
  });

  it("handles a multi-line header", () => {
    const text = "Class My.A Extends %Persistent\n  [ Abstract,\n    Final ]\n{\n}\n";
    const edit = computeClassHeaderEdit(text, [{ name: "Final" }]);
    expect(edit).toEqual({ startLine: 1, endLine: 4, text: "Class My.A Extends %Persistent [ Final ]\n{" });
    expect(parseUdlClass(applyClassHeaderEdit(text, [{ name: "Final" }])!).keywords).toEqual([{ name: "Final" }]);
  });

  it("keeps imports above and returns null without a class", () => {
    expect(applyClassHeaderEdit("Include %occInclude\nClass A\n{\n}\n", [{ name: "Final" }])).toBe(
      "Include %occInclude\nClass A [ Final ]\n{\n}\n",
    );
    expect(computeClassHeaderEdit("nothing here", [])).toBeNull();
  });
});
