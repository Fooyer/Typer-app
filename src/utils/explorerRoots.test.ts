import { describe, expect, it } from "vitest";
import {
  findMatchingRoots,
  orderForActive,
  resolveActiveRootId,
  rootHeaderLabel,
} from "./explorerRoots";

const roots = [
  { id: "r1", connectionId: "c1", namespace: "USER" },
  { id: "r2", connectionId: "c2", namespace: "USER" },
  { id: "r3", connectionId: "c1", namespace: "APP" },
];

describe("resolveActiveRootId", () => {
  it("keeps the requested root when it exists", () => {
    expect(resolveActiveRootId(roots, "r2")).toBe("r2");
  });
  it("falls back to the first root when missing or null", () => {
    expect(resolveActiveRootId(roots, "gone")).toBe("r1");
    expect(resolveActiveRootId(roots, null)).toBe("r1");
  });
  it("is null with no roots", () => {
    expect(resolveActiveRootId([], "r1")).toBeNull();
  });
});

describe("rootHeaderLabel", () => {
  it("uses the connection name", () => {
    expect(rootHeaderLabel(roots[0], { name: "Dev", host: "h", port: 1 })).toEqual({
      text: "Dev · USER",
      missing: false,
    });
  });
  it("falls back to host:port when the name is blank", () => {
    expect(rootHeaderLabel(roots[0], { name: "", host: "srv", port: 52773 }).text).toBe(
      "srv:52773 · USER",
    );
  });
  it("shows the id, flagged as missing, when the connection is gone", () => {
    expect(rootHeaderLabel(roots[0], undefined)).toEqual({ text: "c1 · USER", missing: true });
  });
  it("prefers the root's own label", () => {
    expect(rootHeaderLabel({ ...roots[0], label: "Meu" }, undefined).text).toBe("Meu");
  });
});

describe("findMatchingRoots", () => {
  it("returns roots with the same connection and namespace", () => {
    expect(findMatchingRoots(roots, "c1", "APP").map((r) => r.id)).toEqual(["r3"]);
    expect(findMatchingRoots(roots, "c9", "APP")).toEqual([]);
  });
});

describe("orderForActive", () => {
  it("moves the active root first", () => {
    expect(orderForActive(roots, "r3").map((r) => r.id)).toEqual(["r3", "r1", "r2"]);
  });
  it("keeps the order when the active root is absent", () => {
    expect(orderForActive(roots, "zz").map((r) => r.id)).toEqual(["r1", "r2", "r3"]);
  });
});
