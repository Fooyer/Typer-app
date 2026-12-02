import { describe, expect, it } from "vitest";
import { fileKindFor } from "./Icon";

describe("fileKindFor", () => {
  it("maps IRIS document extensions to kinds", () => {
    expect(fileKindFor("User.Person.cls")).toBe("class");
    expect(fileKindFor("MyRoutine.mac")).toBe("routine");
    expect(fileKindFor("MyRoutine.int")).toBe("intermediate");
    expect(fileKindFor("Macros.inc")).toBe("include");
    expect(fileKindFor("Demo.Process.bpl")).toBe("bpl");
    expect(fileKindFor("/csp/app/index.csp")).toBe("web");
  });

  it("is case-insensitive", () => {
    expect(fileKindFor("README.MD")).toBe("markdown");
  });

  it("falls back to a generic file", () => {
    expect(fileKindFor("NoExtension")).toBe("file");
    expect(fileKindFor("archive.xyz")).toBe("file");
  });
});
