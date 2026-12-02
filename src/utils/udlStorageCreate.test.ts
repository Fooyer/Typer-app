import { describe, expect, it } from "vitest";
import { parseUdlClass } from "./udlClass";
import {
  computeInsertStorage,
  defaultStorageLocations,
  parseStorageBody,
  parseStorageMember,
  replaceRawBlocks,
  serializeStorageBody,
  validateStorageName,
  validateXmlBlock,
} from "./udlStorage";

const CLASS = `Class Demo.Person Extends %Persistent
{

Property Name As %String;

}`;

function applyInsert(opts: Parameters<typeof computeInsertStorage>[2]): string {
  const edit = computeInsertStorage(CLASS, "Demo.Person", opts)!;
  expect(edit).not.toBeNull();
  const lines = CLASS.split("\n");
  return [...lines.slice(0, edit.startLine - 1), edit.text, ...lines.slice(edit.endLine)].join("\n");
}

describe("storage creation helpers", () => {
  it("derives default locations from the class name", () => {
    expect(defaultStorageLocations("Demo.Person")).toEqual({
      dataLocation: "^Demo.PersonD",
      indexLocation: "^Demo.PersonI",
      idLocation: "^Demo.PersonD",
    });
  });

  it("validates the storage name (required, identifier, unique)", () => {
    expect(validateStorageName("", [])).toMatch(/obrigat/i);
    expect(validateStorageName("1abc", [])).not.toBeNull();
    expect(validateStorageName("a b", [])).not.toBeNull();
    expect(validateStorageName("Default", ["default"])).toMatch(/existe/i);
    expect(validateStorageName("Default", ["Other"])).toBeNull();
  });

  it("inserts a persistent storage before the closing brace", () => {
    const out = applyInsert({ name: "Default", kind: "persistent" });
    const info = parseUdlClass(out);
    const st = info.members.find((m) => m.kind === "Storage")!;
    expect(st.name).toBe("Default");
    const model = parseStorageMember(out, st)!;
    expect(model.fields).toMatchObject({
      DataLocation: "^Demo.PersonD",
      IdLocation: "^Demo.PersonD",
      IndexLocation: "^Demo.PersonI",
      Type: "%Storage.Persistent",
    });
    expect(info.members.find((m) => m.kind === "Property")).toBeDefined();
    expect(out.endsWith("}\n\n}")).toBe(true);
    expect(out).not.toContain("}\n\n}\n\n}");
  });

  it("honours custom locations", () => {
    const out = applyInsert({ name: "Default", kind: "persistent", dataLocation: "^X", indexLocation: "^Y", idLocation: "^Z" });
    const st = parseUdlClass(out).members.find((m) => m.kind === "Storage")!;
    expect(parseStorageMember(out, st)!.fields).toMatchObject({ DataLocation: "^X", IndexLocation: "^Y", IdLocation: "^Z" });
  });

  it("builds SQL and custom storages with description", () => {
    const sql = applyInsert({ name: "S", kind: "sql", description: "Meu storage" });
    expect(sql).toContain("/// Meu storage");
    const stSql = parseUdlClass(sql).members.find((m) => m.kind === "Storage")!;
    expect(parseStorageMember(sql, stSql)!.fields.Type).toBe("%Storage.SQL");
    const custom = applyInsert({ name: "C", kind: "custom", customClass: "My.Storage" });
    const stC = parseUdlClass(custom).members.find((m) => m.kind === "Storage")!;
    expect(parseStorageMember(custom, stC)!.fields.Type).toBe("My.Storage");
  });

  it("returns null when the class has no closing brace", () => {
    expect(computeInsertStorage("Class A", "A", { name: "Default", kind: "persistent" })).toBeNull();
  });
});

describe("raw block helpers", () => {
  it("validates well-formed XML blocks", () => {
    expect(validateXmlBlock('<SQLMap name="A"><Global>^X</Global></SQLMap>')).toBeNull();
    expect(validateXmlBlock('<SQLMap name="A"><Global>^X</SQLMap>')).not.toBeNull();
    expect(validateXmlBlock("")).not.toBeNull();
    expect(validateXmlBlock("<A/><B/>")).not.toBeNull();
    expect(validateXmlBlock("<!-- c --><A><B/></A>")).toBeNull();
  });

  it("replaces and removes raw blocks keeping the order", () => {
    const body = `<A>1</A>\n<SQLMap name="X"></SQLMap>\n<Type>t</Type>\n<SQLMap name="Y"></SQLMap>`;
    const model = parseStorageBody(body);
    const idx = model.raw.map((r, i) => (r.startsWith("<SQLMap") ? i : -1)).filter((i) => i >= 0);
    const next = replaceRawBlocks(
      model,
      new Map<number, string | null>([
        [idx[0], '<SQLMap name="X2"></SQLMap>'],
        [idx[1], null],
      ]),
    );
    expect(serializeStorageBody(next)).toBe(`<A>1</A>\n<SQLMap name="X2"></SQLMap>\n<Type>t</Type>`);
  });
});
