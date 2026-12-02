import { describe, expect, it } from "vitest";
import { parseUdlClass } from "./udlClass";
import {
  computeStorageEdit,
  parseStorageBody,
  parseStorageMember,
  serializeStorageBody,
} from "./udlStorage";

const PERSISTENT_BODY = `<Data name="PersonDefaultData">
<Value name="1">
<Value>%%CLASSNAME</Value>
</Value>
<Value name="2">
<Value>Name</Value>
</Value>
</Data>
<DataLocation>^Demo.PersonD</DataLocation>
<DefaultData>PersonDefaultData</DefaultData>
<IdLocation>^Demo.PersonD</IdLocation>
<IndexLocation>^Demo.PersonI</IndexLocation>
<StreamLocation>^Demo.PersonS</StreamLocation>
<Type>%Storage.Persistent</Type>`;

const SQL_BODY = `<ExtentSize>100</ExtentSize>
<SQLMap name="IDKEY">
<Data name="Name">
<Node>1</Node>
</Data>
<Global>^Demo.PersonD</Global>
<Subscript name="1">
<Expression>{ID}</Expression>
</Subscript>
<Type>data</Type>
</SQLMap>
<StreamLocation>^Demo.PersonS</StreamLocation>
<Type>%Storage.SQL</Type>`;

const CLASS = `Class Demo.Person Extends %Persistent
{

Property Name As %String;

Storage Default
{
${PERSISTENT_BODY}
}

}
`;

describe("parseStorageBody", () => {
  it("reads simple fields and data nodes", () => {
    const m = parseStorageBody(PERSISTENT_BODY);
    expect(m.fields.Type).toBe("%Storage.Persistent");
    expect(m.fields.DataLocation).toBe("^Demo.PersonD");
    expect(m.fields.DefaultData).toBe("PersonDefaultData");
    expect(m.data).toHaveLength(1);
    expect(m.data[0].name).toBe("PersonDefaultData");
    expect(m.data[0].values).toEqual([
      { name: "1", value: "%%CLASSNAME" },
      { name: "2", value: "Name" },
    ]);
    expect(m.raw).toHaveLength(0);
  });

  it("reads Attribute, Structure and Subscript of a data node", () => {
    const m = parseStorageBody(`<Data name="Extra">
<Attribute>Foo</Attribute>
<Structure>listnode</Structure>
<Subscript>"x"</Subscript>
<Value name="1">
<Value>a&lt;b</Value>
</Value>
</Data>`);
    expect(m.data[0]).toMatchObject({ name: "Extra", attribute: "Foo", structure: "listnode", subscript: '"x"' });
    expect(m.data[0].values[0].value).toBe("a<b");
  });

  it("keeps SQLMap blocks opaque", () => {
    const m = parseStorageBody(SQL_BODY);
    expect(m.raw).toHaveLength(1);
    expect(m.raw[0]).toContain('<SQLMap name="IDKEY">');
    expect(m.raw[0].trim().endsWith("</SQLMap>")).toBe(true);
    expect(m.fields.Type).toBe("%Storage.SQL");
    expect(m.fields.ExtentSize).toBe("100");
    expect(m.data).toHaveLength(0);
  });

  it("decodes entities in fields", () => {
    const m = parseStorageBody("<IdExpression>$i(^X)&lt;1 &amp;&amp; 2</IdExpression>");
    expect(m.fields.IdExpression).toBe("$i(^X)<1 && 2");
  });

  it("does not throw on an empty body", () => {
    const m = parseStorageBody("");
    expect(m.fields).toEqual({});
    expect(serializeStorageBody(m)).toBe("");
  });
});

describe("serializeStorageBody", () => {
  it("round-trips a persistent storage untouched", () => {
    expect(serializeStorageBody(parseStorageBody(PERSISTENT_BODY))).toBe(PERSISTENT_BODY);
  });

  it("round-trips an SQL storage untouched", () => {
    expect(serializeStorageBody(parseStorageBody(SQL_BODY))).toBe(SQL_BODY);
  });

  it("round-trips unknown elements, comments and unescaped text", () => {
    const body = `<!-- hi -->
<Foo bar="1"><Baz>x</Baz></Foo>
<IdFunction>sequence</IdFunction>
<Weird>a > b</Weird>`;
    expect(serializeStorageBody(parseStorageBody(body))).toBe(body);
  });

  it("encodes values when a field changes", () => {
    const m = parseStorageBody(PERSISTENT_BODY);
    m.fields.IdExpression = "a<b";
    const out = serializeStorageBody(m);
    expect(out).toContain("<IdExpression>a&lt;b</IdExpression>");
    // inserted alphabetically: after DefaultData, before IdLocation
    expect(out.indexOf("<IdExpression>")).toBeGreaterThan(out.indexOf("<DefaultData>"));
    expect(out.indexOf("<IdExpression>")).toBeLessThan(out.indexOf("<IdLocation>"));
  });

  it("removes an empty field", () => {
    const m = parseStorageBody(PERSISTENT_BODY);
    delete m.fields.StreamLocation;
    expect(serializeStorageBody(m)).not.toContain("StreamLocation");
  });

  it("edits and adds data values", () => {
    const m = parseStorageBody(PERSISTENT_BODY);
    m.data[0].values[1].value = "Nome";
    m.data[0].values.push({ name: "3", value: "Age" });
    const out = serializeStorageBody(m);
    expect(out).toContain("<Value>Nome</Value>");
    expect(out).toContain('<Value name="3">\n<Value>Age</Value>\n</Value>');
  });

  it("puts a new data node after the existing ones", () => {
    const m = parseStorageBody(PERSISTENT_BODY);
    m.data.push({ name: "Other", values: [{ name: "1", value: "X" }] });
    const out = serializeStorageBody(m);
    expect(out.indexOf('<Data name="Other">')).toBeGreaterThan(out.indexOf("</Data>"));
    expect(out.indexOf('<Data name="Other">')).toBeLessThan(out.indexOf("<DataLocation>"));
  });

  it("builds canonical order for a model without source order", () => {
    const out = serializeStorageBody({
      fields: { Type: "%Storage.Persistent", DataLocation: "^A" },
      data: [{ name: "D", values: [{ name: "1", value: "x" }] }],
      raw: [],
    });
    expect(out).toBe(
      '<Data name="D">\n<Value name="1">\n<Value>x</Value>\n</Value>\n</Data>\n<DataLocation>^A</DataLocation>\n<Type>%Storage.Persistent</Type>',
    );
  });
});

describe("computeStorageEdit", () => {
  const info = parseUdlClass(CLASS);
  const member = info.members.find((m) => m.kind === "Storage")!;

  it("targets only the lines between { and }", () => {
    const model = parseStorageMember(CLASS, member)!;
    model.fields.DataLocation = "^Demo.PersonX";
    const edit = computeStorageEdit(CLASS, member, model)!;
    expect(edit.startLine).toBe(member.bodyStartLine! + 1);
    expect(edit.endLine).toBe(member.endLine - 1);
    expect(edit.text).toContain("<DataLocation>^Demo.PersonX</DataLocation>");
    const lines = CLASS.split("\n");
    expect(lines[edit.startLine - 1]).toBe('<Data name="PersonDefaultData">');
    expect(lines[edit.endLine - 1]).toBe("<Type>%Storage.Persistent</Type>");
  });

  it("is a no-op text-wise for an untouched model", () => {
    const model = parseStorageMember(CLASS, member)!;
    expect(computeStorageEdit(CLASS, member, model)!.text).toBe(PERSISTENT_BODY);
  });

  it("returns null when the member no longer matches", () => {
    const model = parseStorageMember(CLASS, member)!;
    expect(computeStorageEdit("Class A {\n}\n", member, model)).toBeNull();
  });

  it("handles an empty body", () => {
    const src = "Class A Extends %Persistent\n{\n\nStorage Default\n{\n}\n\n}\n";
    const m = parseUdlClass(src).members.find((x) => x.kind === "Storage")!;
    const model = parseStorageBody("");
    model.fields.Type = "%Storage.Persistent";
    const edit = computeStorageEdit(src, m, model)!;
    expect(edit.startLine).toBe(m.endLine);
    expect(edit.endLine).toBe(m.endLine);
    expect(edit.text).toBe("<Type>%Storage.Persistent</Type>\n}");
  });
});
