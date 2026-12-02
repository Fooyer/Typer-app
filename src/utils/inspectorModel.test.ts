import { describe, expect, it } from "vitest";
import { parseUdlClass } from "./udlClass";
import { hasSqlMap, inspectorRows, memberSummary, modifiedRowNames } from "./inspectorModel";
import { parseStorageMember } from "./udlStorage";

const CLASS = `Class Demo.Person Extends %Persistent [ Owner = {_SYSTEM} ]
{

Property Name As %String [ Required ];

Property Age As %Integer;

Storage Default
{
<Data name="PersonDefaultData">
<Value name="1">
<Value>%%CLASSNAME</Value>
</Value>
</Data>
<DataLocation>^Demo.PersonD</DataLocation>
<Type>%Storage.Persistent</Type>
}

}`;

describe("inspectorRows", () => {
  it("lists class keywords with the set ones present", () => {
    const info = parseUdlClass(CLASS);
    const rows = inspectorRows(CLASS, info, "Class", undefined);
    expect(rows.find((r) => r.name === "Owner")).toMatchObject({ present: true, value: "{_SYSTEM}" });
  });

  it("adds Data Nodes (and no SQL map) for persistent storage", () => {
    const info = parseUdlClass(CLASS);
    const st = info.members.find((m) => m.kind === "Storage")!;
    const rows = inspectorRows(CLASS, info, "Storage", st);
    const data = rows.find((r) => r.name === "Data Nodes")!;
    expect(data.special).toBe("dataNodes");
    expect(data.value).toBe("1 nó");
    expect(rows.find((r) => r.name === "SQL Storage Map")).toBeUndefined();
    expect(rows.find((r) => r.name === "DataLocation")).toMatchObject({ value: "^Demo.PersonD", present: true });
  });

  it("adds SQL Storage Map for SQL storages", () => {
    const text = `Class A Extends %Persistent
{

Storage S
{
<SQLMap name="IDKEY">
<Global>^A</Global>
</SQLMap>
<Type>%Storage.SQL</Type>
}

}`;
    const info = parseUdlClass(text);
    const st = info.members.find((m) => m.kind === "Storage")!;
    expect(hasSqlMap(parseStorageMember(text, st)!)).toBe(true);
    const rows = inspectorRows(text, info, "Storage", st);
    expect(rows.find((r) => r.name === "SQL Storage Map")).toMatchObject({ special: "sqlMap", value: "1 mapa" });
  });
});

describe("memberSummary", () => {
  it("lists members of the category with their type", () => {
    const info = parseUdlClass(CLASS);
    expect(memberSummary(info, "Property")).toEqual([
      { key: "Property:Name", name: "Name", type: "%String" },
      { key: "Property:Age", name: "Age", type: "%Integer" },
    ]);
  });
});

describe("modifiedRowNames", () => {
  it("is empty when nothing changed", () => {
    expect(modifiedRowNames(CLASS, CLASS, "Class", null).size).toBe(0);
  });

  it("flags class keywords that differ from the saved text", () => {
    const saved = CLASS.replace(" [ Owner = {_SYSTEM} ]", "");
    expect([...modifiedRowNames(CLASS, saved, "Class", null)]).toEqual(["Owner"]);
  });

  it("flags member keywords that differ from the saved text", () => {
    const saved = CLASS.replace("[ Required ]", "");
    expect([...modifiedRowNames(CLASS, saved, "Property", "Property:Name")]).toEqual(["Required"]);
  });

  it("flags every set keyword of a member that is not in the saved text", () => {
    const saved = CLASS.replace("Property Name As %String [ Required ];\n\n", "");
    expect(modifiedRowNames(CLASS, saved, "Property", "Property:Name").has("Required")).toBe(true);
  });

  it("flags Data Nodes when the data changed", () => {
    const saved = CLASS.replace("<Value>%%CLASSNAME</Value>", "<Value>Name</Value>");
    expect(modifiedRowNames(CLASS, saved, "Storage", "Storage:Default").has("Data Nodes")).toBe(true);
  });
});
