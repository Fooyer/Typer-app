import { describe, expect, it } from "vitest";
import { resolveDefinition, type DefinitionHost } from "./definitionResolver";
import type { DefinitionTarget } from "./definitionTarget";

const CURRENT = [
  "Include App",
  "Class App.Order Extends (Base, %Persistent)",
  "{",
  "Property Customer As App.Customer;",
  "Method Total() As %Numeric",
  "{",
  "  Quit 1",
  "}",
  "}",
];

const DOCS: Record<string, string> = {
  "App.Base.cls": ["Class App.Base Extends Root", "{", "Method Audit() {}", "}"].join("\n"),
  "App.Root.cls": ["Class App.Root", "{", "", "ClassMethod Log(msg) {}", "}"].join("\n"),
  "App.Customer.cls": ["Class App.Customer", "{", "Method Greet() {}", "}"].join("\n"),
  "%Library.Persistent.cls": ["Class %Library.Persistent", "{", "Method %Save() {}", "}"].join("\n"),
  "App.inc": ["#include Deep", "#define Local 1"].join("\n"),
  "Deep.inc": ["", "#define DeepOne 1"].join("\n"),
  "Util.mac": ["Util", " q", "Fmt(x)", " q x"].join("\n"),
};

function host(overrides: Partial<DefinitionHost> = {}): DefinitionHost {
  return {
    fetchDocument: async (name) => DOCS[name] ?? null,
    memberOrigin: async () => null,
    propertyType: async () => null,
    variableType: async () => null,
    ...overrides,
  };
}

const resolve = (target: DefinitionTarget, h = host(), line = 7) => resolveDefinition(target, CURRENT, line, h);

describe("resolveDefinition", () => {
  it("..Method declared in the current (possibly unsaved) document stays in the document", async () => {
    expect(
      await resolve({ kind: "member", root: { type: "self" }, path: [], member: "Total", memberKind: "method" }),
    ).toEqual({ location: { docName: null, line: 5 } });
  });

  it("inherited ..Method walks short-named superclasses by source", async () => {
    const result = await resolve({
      kind: "member",
      root: { type: "self" },
      path: [],
      member: "Log",
      memberKind: "method",
    });
    expect(result).toMatchObject({ location: { docName: "App.Root.cls", line: 4 } });
  });

  it("prefers the server's Origin when available", async () => {
    const result = await resolve(
      { kind: "member", root: { type: "self" }, path: [], member: "%Save", memberKind: "method" },
      host({ memberOrigin: async (cls, m) => (cls === "App.Order" && m === "%Save" ? "%Library.Persistent" : null) }),
    );
    expect(result).toMatchObject({ location: { docName: "%Library.Persistent.cls", line: 3 } });
  });

  it("..Prop.Method follows the property declared in the document", async () => {
    const result = await resolve({
      kind: "member",
      root: { type: "self" },
      path: ["Customer"],
      member: "Greet",
      memberKind: "method",
    });
    expect(result).toMatchObject({ location: { docName: "App.Customer.cls", line: 3 } });
  });

  it("variable.Method uses the inferred type, resolving short names", async () => {
    const result = await resolve(
      { kind: "member", root: { type: "variable", name: "c" }, path: [], member: "Greet", memberKind: "method" },
      host({ variableType: async () => "Customer" }),
    );
    expect(result).toMatchObject({ location: { docName: "App.Customer.cls", line: 3 } });
  });

  it("reports when a variable's type is unknown", async () => {
    const result = await resolve({
      kind: "member",
      root: { type: "variable", name: "x" },
      path: [],
      member: "Foo",
      memberKind: "method",
    });
    expect(result).toHaveProperty("error");
  });

  it("##super looks only in the superclasses", async () => {
    const result = await resolve({ kind: "member", root: { type: "super" }, path: [], member: "Audit", memberKind: "method" });
    expect(result).toMatchObject({ location: { docName: "App.Base.cls", line: 3 } });
  });

  it("class short names resolve by package; %Name by %Library", async () => {
    expect(await resolve({ kind: "class", name: "Customer" })).toMatchObject({
      location: { docName: "App.Customer.cls", line: 1 },
    });
    expect(await resolve({ kind: "class", name: "%Persistent" })).toMatchObject({
      location: { docName: "%Library.Persistent.cls" },
    });
    expect(await resolve({ kind: "class", name: "Nope" })).toHaveProperty("error");
  });

  it("macros: current document, then includes recursively", async () => {
    expect(await resolve({ kind: "macro", name: "DeepOne" })).toMatchObject({
      location: { docName: "Deep.inc", line: 2 },
    });
    expect(await resolve({ kind: "macro", name: "Missing" })).toHaveProperty("error");
  });

  it("routine labels", async () => {
    expect(await resolve({ kind: "label", label: "Fmt", routine: "Util" })).toMatchObject({
      location: { docName: "Util.mac", line: 3 },
    });
    expect(await resolve({ kind: "label", routine: "Util" })).toMatchObject({
      location: { docName: "Util.mac", line: 1 },
    });
  });
});
