import { describe, expect, it } from "vitest";
import { parseUdlClass } from "./udlClass";

const REALISTIC = `/// Customer record.
/// Second doc line.
Class My.App.Customer Extends (%Persistent, %Populate) [ Abstract, CompileAfter = My.Base, Owner = {_SYSTEM} ]
{

/// Max name size.
Parameter MAXNAME As INTEGER = 50;

Parameter GREETING = "a ] , b";

/// The name.
Property Name As %String(MAXLEN = 50) [ Required ];

Property Tags As list Of %String;

Relationship Orders As My.App.Order [ Cardinality = many, Inverse = Customer ];

Index NameIdx On (Name, Id) [ Unique ];

ForeignKey CityFK(CityId) References My.App.City(Id) [ OnDelete = cascade ];

Method Hello(name As %String = "x;y", count As %Integer = 1) As %Status
{
    Set msg = "brace { in string and ""quote"" }"
    // comment with } brace
    ; another } comment
    #; and } one more
    /* block } comment
       still } here */
    If count {
        Write msg
    }
    Quit $$$OK
}

ClassMethod Run() [ Language = objectscript ]
{
    Quit 1
}

ClientMethod OnClick() [ Language = javascript ]
{
    alert("x");
}

Method Abstr() [ Abstract ];

Query ByName(name As %String) As %SQLQuery(CONTAINID = 1) [ SqlProc ]
{
SELECT ID FROM Customer WHERE Name %STARTSWITH :name
}

Trigger AfterIns [ Event = INSERT, Time = AFTER ]
{
    Do ##class(A).B()
}

Projection Proj As My.Projector(Opt = 1);

XData Meta [ MimeType = application/json ]
{
{ "a": "}" }
}

Storage Default
{
<Data name="X">
<Value name="1">
<Value>%%CLASSNAME</Value>
</Value>
</Data>
<Type>%Storage.Persistent</Type>
}

}
`;

describe("parseUdlClass", () => {
  const res = parseUdlClass(REALISTIC);
  const byName = (n: string) => res.members.find((m) => m.name === n)!;
  const lines = REALISTIC.split("\n");

  it("parses the class header", () => {
    expect(res.errors).toEqual([]);
    expect(res.name).toBe("My.App.Customer");
    expect(res.extends).toEqual(["%Persistent", "%Populate"]);
    expect(res.keywords).toEqual([
      { name: "Abstract" },
      { name: "CompileAfter", value: "My.Base" },
      { name: "Owner", value: "{_SYSTEM}" },
    ]);
    expect(res.docStartLine).toBe(1);
    expect(res.doc).toEqual(["Customer record.", "Second doc line."]);
    expect(res.startLine).toBe(3);
    expect(res.headerEndLine).toBe(4);
    expect(lines[res.endLine! - 1]).toBe("}");
    expect(res.endLine).toBe(lines.length - 1);
  });

  it("finds every member kind in order", () => {
    expect(res.members.map((m) => m.kind)).toEqual([
      "Parameter",
      "Parameter",
      "Property",
      "Property",
      "Relationship",
      "Index",
      "ForeignKey",
      "Method",
      "ClassMethod",
      "ClientMethod",
      "Method",
      "Query",
      "Trigger",
      "Projection",
      "XData",
      "Storage",
    ]);
  });

  it("parses parameters", () => {
    const p = byName("MAXNAME");
    expect(p.type).toBe("INTEGER");
    expect(p.value).toBe("50");
    expect(p.doc).toEqual(["Max name size."]);
    expect(byName("GREETING").value).toBe('"a ] , b"');
  });

  it("parses properties, type params and keywords", () => {
    const p = byName("Name");
    expect(p.type).toBe("%String");
    expect(p.typeParams).toBe("MAXLEN = 50");
    expect(p.keywords).toEqual([{ name: "Required" }]);
    expect(p.doc).toEqual(["The name."]);
    expect(byName("Tags").type).toBe("list Of %String");
    const r = byName("Orders");
    expect(r.type).toBe("My.App.Order");
    expect(r.keywords).toEqual([
      { name: "Cardinality", value: "many" },
      { name: "Inverse", value: "Customer" },
    ]);
  });

  it("parses index and foreign key", () => {
    const i = byName("NameIdx");
    expect(i.on).toBe("(Name, Id)");
    expect(i.keywords).toEqual([{ name: "Unique" }]);
    const f = byName("CityFK");
    expect(f.args).toBe("CityId");
    expect(f.references).toBe("My.App.City(Id)");
  });

  it("parses methods with arguments, return type and ranges", () => {
    const m = byName("Hello");
    expect(m.args).toBe('name As %String = "x;y", count As %Integer = 1');
    expect(m.type).toBe("%Status");
    expect(m.hasBody).toBe(true);
    expect(lines[m.startLine - 1]).toMatch(/^Method Hello/);
    expect(m.headerEndLine).toBe(m.startLine + 1);
    expect(lines[m.bodyStartLine! - 1]).toBe("{");
    expect(lines[m.endLine - 1]).toBe("}");
    expect(lines[m.endLine]).toBe("");
    expect(byName("Run").keywords).toEqual([{ name: "Language", value: "objectscript" }]);
    expect(byName("Abstr").hasBody).toBe(false);
    expect(byName("Abstr").endLine).toBe(byName("Abstr").startLine);
  });

  it("parses query, trigger, projection, xdata and storage", () => {
    const q = byName("ByName");
    expect(q.type).toBe("%SQLQuery");
    expect(q.typeParams).toBe("CONTAINID = 1");
    expect(q.args).toBe("name As %String");
    expect(byName("AfterIns").keywords).toEqual([
      { name: "Event", value: "INSERT" },
      { name: "Time", value: "AFTER" },
    ]);
    expect(byName("Proj").type).toBe("My.Projector");
    const x = byName("Meta");
    expect(lines[x.endLine - 1]).toBe("}");
    expect(lines[x.endLine - 2]).toBe('{ "a": "}" }');
    const s = byName("Default");
    expect(s.kind).toBe("Storage");
    expect(lines[s.endLine - 1]).toBe("}");
    expect(lines[s.endLine - 2]).toBe("<Type>%Storage.Persistent</Type>");
  });
});

describe("parseUdlClass edge cases", () => {
  it("handles multi-line declarations and CRLF", () => {
    const text = [
      "Class A.B Extends %RegisteredObject",
      "{",
      "Property Foo As %String(",
      "    MAXLEN = 10",
      ") [",
      '    Required, InitialExpression = "a,b]c",',
      "    SqlFieldName = Foo",
      "];",
      "",
      "Method Long(",
      "    a As %Integer,",
      "    b As %String) As %Status [ Private,",
      "    ProcedureBlock = 1 ]",
      "{",
      "    Quit $$$OK",
      "}",
      "}",
    ].join("\r\n");
    const res = parseUdlClass(text);
    expect(res.errors).toEqual([]);
    const [p, m] = res.members;
    expect(p.startLine).toBe(3);
    expect(p.headerEndLine).toBe(8);
    expect(p.endLine).toBe(8);
    expect(p.typeParams).toBe("MAXLEN = 10");
    expect(p.keywords).toEqual([
      { name: "Required" },
      { name: "InitialExpression", value: '"a,b]c"' },
      { name: "SqlFieldName", value: "Foo" },
    ]);
    expect(m.startLine).toBe(10);
    expect(m.headerEndLine).toBe(14);
    expect(m.bodyStartLine).toBe(14);
    expect(m.endLine).toBe(16);
    expect(m.keywords).toEqual([{ name: "Private" }, { name: "ProcedureBlock", value: "1" }]);
    expect(m.args).toBe("a As %Integer, b As %String");
    expect(res.endLine).toBe(17);
  });

  it("keeps doc comment start separate from the declaration start", () => {
    const res = parseUdlClass("Class A {\n/// one\n/// two\nProperty P As %String;\n}\n");
    const p = res.members[0];
    expect(p.docStartLine).toBe(2);
    expect(p.startLine).toBe(4);
    expect(p.doc).toEqual(["one", "two"]);
  });

  it("falls back to brace counting when the class is indented", () => {
    const text = [
      "Class A {",
      "  Method M() {",
      '    Set x = "}" // }',
      "    If 1 {",
      "      Quit",
      "    }",
      "  }",
      "  Property P As %String;",
      "}",
    ].join("\n");
    const res = parseUdlClass(text);
    expect(res.errors).toEqual([]);
    expect(res.members.map((m) => [m.name, m.startLine, m.endLine])).toEqual([
      ["M", 2, 7],
      ["P", 8, 8],
    ]);
  });

  it("handles an empty class", () => {
    const res = parseUdlClass("Class A.B\n{\n}\n");
    expect(res.name).toBe("A.B");
    expect(res.members).toEqual([]);
    expect(res.errors).toEqual([]);
    expect(res.endLine).toBe(3);
    expect(parseUdlClass("Class A {}").members).toEqual([]);
  });

  it("handles a single-line method body", () => {
    const res = parseUdlClass("Class A\n{\nMethod M() { Quit 1 }\nProperty P;\n}\n");
    expect(res.members[0].endLine).toBe(3);
    expect(res.members[1].name).toBe("P");
  });

  it("never throws on garbage and reports errors", () => {
    const inputs = [
      "",
      "   \n\n",
      '}{)(]["',
      "Class",
      "Class A {\nProperty",
      "Class A {\nMethod M() {\n  Quit",
      "\u0000\u0001 random ;; {{{",
    ];
    for (const input of inputs) {
      const res = parseUdlClass(input);
      expect(Array.isArray(res.members)).toBe(true);
      expect(Array.isArray(res.errors)).toBe(true);
    }
    expect(parseUdlClass("hello world").errors.length).toBeGreaterThan(0);
    const unterminated = parseUdlClass("Class A {\nMethod M() {\n  Quit\n");
    expect(unterminated.members[0].name).toBe("M");
    expect(unterminated.errors.length).toBeGreaterThan(0);
  });
});
