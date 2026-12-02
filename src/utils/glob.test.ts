import { describe, expect, it } from "vitest";
import { matchesAnyGlob, matchesGlob } from "./glob";

describe("matchesGlob", () => {
  it("matches everything for an empty or blank pattern", () => {
    expect(matchesGlob("", "Any.Thing.cls")).toBe(true);
    expect(matchesGlob("   ", "Any.Thing.cls")).toBe(true);
  });

  it("supports * across dots and slashes", () => {
    expect(matchesGlob("*.cls", "Demo.Utils.Helper.cls")).toBe(true);
    expect(matchesGlob("Demo.*", "Demo.Utils.Helper.cls")).toBe(true);
    expect(matchesGlob("csp/*", "csp/app/index.csp")).toBe(true);
    expect(matchesGlob("*.cls", "Demo.mac")).toBe(false);
  });

  it("supports ? as exactly one character", () => {
    expect(matchesGlob("A?.cls", "AB.cls")).toBe(true);
    expect(matchesGlob("A?.cls", "A.cls")).toBe(false);
    expect(matchesGlob("A?.cls", "ABC.cls")).toBe(false);
  });

  it("is case-insensitive and anchored", () => {
    expect(matchesGlob("demo.*", "DEMO.Foo.cls")).toBe(true);
    expect(matchesGlob("Demo", "Demo.cls")).toBe(false);
    expect(matchesGlob("emo.*", "Demo.cls")).toBe(false);
  });

  it("treats regex metacharacters literally", () => {
    expect(matchesGlob("a.b", "axb")).toBe(false);
    expect(matchesGlob("a.b", "a.b")).toBe(true);
    expect(matchesGlob("a+b(1)", "a+b(1)")).toBe(true);
    expect(matchesGlob("[x]", "[x]")).toBe(true);
    expect(matchesGlob("[x]", "x")).toBe(false);
  });
});

describe("matchesAnyGlob", () => {
  it("matches everything when the list is empty", () => {
    expect(matchesAnyGlob("", "Foo.cls")).toBe(true);
    expect(matchesAnyGlob(" , ,", "Foo.cls")).toBe(true);
  });

  it("matches if any comma-separated pattern matches", () => {
    expect(matchesAnyGlob("*.cls,*.int", "Foo.int")).toBe(true);
    expect(matchesAnyGlob("*.cls, *.int", "Foo.int")).toBe(true);
    expect(matchesAnyGlob("*.cls,*.int", "Foo.mac")).toBe(false);
  });
});
