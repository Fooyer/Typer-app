import { describe, expect, it } from "vitest";
import { parseServerUrl } from "./serverUrl";

describe("parseServerUrl", () => {
  it("parses https with port and prefix", () => {
    expect(parseServerUrl("https://host.com:1972/api/prefix")).toEqual({
      host: "host.com",
      port: 1972,
      https: true,
      pathPrefix: "/api/prefix",
    });
  });

  it("uses default ports", () => {
    expect(parseServerUrl("http://srv")).toEqual({ host: "srv", port: 80, https: false, pathPrefix: "" });
    expect(parseServerUrl("https://srv")).toEqual({ host: "srv", port: 443, https: true, pathPrefix: "" });
  });

  it("strips trailing slashes and whitespace", () => {
    expect(parseServerUrl("  http://localhost:52773/irisapp/// \n")).toEqual({
      host: "localhost",
      port: 52773,
      https: false,
      pathPrefix: "/irisapp",
    });
    expect(parseServerUrl("http://localhost:52773/")?.pathPrefix).toBe("");
  });

  it("ignores query and hash", () => {
    expect(parseServerUrl("http://h:1/a/b?x=1#y")?.pathPrefix).toBe("/a/b");
  });

  it("returns null for invalid input", () => {
    expect(parseServerUrl("")).toBeNull();
    expect(parseServerUrl("localhost")).toBeNull();
    expect(parseServerUrl("localhost:52773")).toBeNull();
    expect(parseServerUrl("ftp://host")).toBeNull();
    expect(parseServerUrl("http://")).toBeNull();
    expect(parseServerUrl("not a url")).toBeNull();
  });
});
