import { describe, expect, it } from "vitest";
import {
  buildXmlImportPath,
  isXmlImportSupported,
  parseXmlImportResponse,
  summarizeImport,
} from "./xmlImport";

describe("buildXmlImportPath", () => {
  it("builds the v7 cvt/xml/doc path", () => {
    expect(buildXmlImportPath("", "USER")).toBe("/api/atelier/v7/USER/cvt/xml/doc");
  });
  it("normalizes the prefix slashes", () => {
    expect(buildXmlImportPath("iris/", "USER")).toBe("/iris/api/atelier/v7/USER/cvt/xml/doc");
    expect(buildXmlImportPath("/iris//", "USER")).toBe("/iris/api/atelier/v7/USER/cvt/xml/doc");
    expect(buildXmlImportPath("  /a/b ", "USER")).toBe("/a/b/api/atelier/v7/USER/cvt/xml/doc");
    expect(buildXmlImportPath(undefined, "USER")).toBe("/api/atelier/v7/USER/cvt/xml/doc");
    expect(buildXmlImportPath("/", "USER")).toBe("/api/atelier/v7/USER/cvt/xml/doc");
  });
  it("encodes the namespace", () => {
    expect(buildXmlImportPath("", "%SYS")).toBe("/api/atelier/v7/%25SYS/cvt/xml/doc");
    expect(buildXmlImportPath("", "A B")).toBe("/api/atelier/v7/A%20B/cvt/xml/doc");
  });
});

describe("isXmlImportSupported", () => {
  it("requires api >= 7", () => {
    expect(isXmlImportSupported(6)).toBe(false);
    expect(isXmlImportSupported(7)).toBe(true);
    expect(isXmlImportSupported(8)).toBe(true);
    expect(isXmlImportSupported(undefined)).toBe(false);
  });
});

describe("parseXmlImportResponse", () => {
  it("parses result.content as a flat doc list", () => {
    const body = JSON.stringify({
      status: { errors: [], summary: "" },
      result: { content: [{ name: "A.B.cls", content: ["Class A.B", "{", "}"] }] },
    });
    expect(parseXmlImportResponse(body)).toEqual({
      docs: [{ name: "A.B.cls", lines: ["Class A.B", "{", "}"] }],
      errors: [],
    });
  });
  it("flattens nested content (per-file groups)", () => {
    const body = JSON.stringify({
      result: {
        content: [
          { content: [{ name: "A.cls", content: ["x"] }, { name: "B.mac", content: ["y"] }] },
        ],
      },
    });
    expect(parseXmlImportResponse(body).docs.map((d) => d.name)).toEqual(["A.cls", "B.mac"]);
  });
  it("accepts docs directly in result (array)", () => {
    const body = JSON.stringify({ result: [{ name: "A.cls", content: ["x"] }] });
    expect(parseXmlImportResponse(body).docs).toEqual([{ name: "A.cls", lines: ["x"] }]);
  });
  it("splits string content into lines", () => {
    const body = JSON.stringify({ result: { content: [{ name: "A.cls", content: "a\r\nb" }] } });
    expect(parseXmlImportResponse(body).docs[0].lines).toEqual(["a", "b"]);
  });
  it("surfaces status.errors in several forms", () => {
    const body = JSON.stringify({
      status: { errors: ["boom", { error: "bad xml" }, { message: "oops" }, { code: 5 }] },
      result: {},
    });
    const parsed = parseXmlImportResponse(body);
    expect(parsed.docs).toEqual([]);
    expect(parsed.errors).toEqual(["boom", "bad xml", "oops", JSON.stringify({ code: 5 })]);
  });
  it("uses status.summary when errors is empty", () => {
    const body = JSON.stringify({ status: { errors: [], summary: "Failed" }, result: {} });
    expect(parseXmlImportResponse(body).errors).toEqual(["Failed"]);
  });
  it("returns empty for an empty result", () => {
    expect(parseXmlImportResponse(JSON.stringify({ result: { content: [] } }))).toEqual({ docs: [], errors: [] });
    expect(parseXmlImportResponse(JSON.stringify({}))).toEqual({ docs: [], errors: [] });
  });
  it("reports non-JSON bodies", () => {
    const parsed = parseXmlImportResponse("<html>");
    expect(parsed.docs).toEqual([]);
    expect(parsed.errors.length).toBe(1);
  });
  it("ignores entries without a name", () => {
    const body = JSON.stringify({ result: { content: [{ content: ["x"] }, { name: 3, content: [] }] } });
    expect(parseXmlImportResponse(body).docs).toEqual([]);
  });
});

describe("summarizeImport", () => {
  it("formats counts", () => {
    expect(summarizeImport(3, 1)).toBe("3 importados, 1 com erro");
    expect(summarizeImport(0, 0)).toBe("0 importados, 0 com erro");
  });
});
