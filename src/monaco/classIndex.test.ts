import { beforeEach, describe, expect, it } from "vitest";
import {
  classSourceKey,
  clearKnownClassesFor,
  getKnownClasses,
  getKnownClassesBySource,
  setKnownClassesFor,
} from "./classIndex";

describe("classIndex", () => {
  beforeEach(() => {
    clearKnownClassesFor("a");
    clearKnownClassesFor("b");
  });

  it("is empty with no sources", () => {
    expect(getKnownClasses()).toEqual([]);
  });

  it("unions the names of all sources without duplicates", () => {
    setKnownClassesFor("a", ["X.One", "X.Two"]);
    setKnownClassesFor("b", ["X.Two", "Y.Three"]);
    expect([...getKnownClasses()].sort()).toEqual(["X.One", "X.Two", "Y.Three"]);
  });

  it("replaces a source's names when set again", () => {
    setKnownClassesFor("a", ["X.One"]);
    setKnownClassesFor("a", ["X.Two"]);
    expect(getKnownClasses()).toEqual(["X.Two"]);
  });

  it("drops a source's names when cleared, keeping the others", () => {
    setKnownClassesFor("a", ["X.One"]);
    setKnownClassesFor("b", ["Y.Two"]);
    clearKnownClassesFor("a");
    expect(getKnownClasses()).toEqual(["Y.Two"]);
  });

  it("exposes the classes per source, without the cleared ones", () => {
    setKnownClassesFor("a", ["X.One"]);
    setKnownClassesFor("b", ["X.One", "Y.Two"]);
    clearKnownClassesFor("b");
    const bySource = getKnownClassesBySource();
    expect([...bySource.keys()]).toEqual(["a"]);
    expect(bySource.get("a")).toEqual(["X.One"]);
  });

  it("builds the source key from connection and namespace", () => {
    expect(classSourceKey("c1", "USER")).toBe("c1|USER");
  });

  it("returns a stable array while nothing changes", () => {
    setKnownClassesFor("a", ["X.One"]);
    expect(getKnownClasses()).toBe(getKnownClasses());
  });
});
