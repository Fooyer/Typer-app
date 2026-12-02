import { describe, expect, it } from "vitest";
import {
  ROOT_READ_ONLY_REASON,
  createSessionSkips,
  effectiveReadOnly,
  findRoot,
  isProdEnvironment,
  shouldConfirmProd,
} from "./prodSafety";

const roots = [
  { id: "r1", connectionId: "c1", namespace: "USER", readOnly: true },
  { id: "r2", connectionId: "c1", namespace: "APP" },
];

describe("isProdEnvironment", () => {
  it("is true only for prod", () => {
    expect(isProdEnvironment({ environment: "prod" })).toBe(true);
    expect(isProdEnvironment({ environment: "dev" })).toBe(false);
    expect(isProdEnvironment(undefined)).toBe(false);
  });
});

describe("findRoot", () => {
  it("matches by connection and namespace", () => {
    expect(findRoot(roots, "c1", "USER")?.id).toBe("r1");
    expect(findRoot(roots, "c1", "OTHER")).toBeUndefined();
    expect(findRoot(roots, undefined, "USER")).toBeUndefined();
  });
});

describe("effectiveReadOnly", () => {
  it("passes server state through when the root is writable", () => {
    expect(effectiveReadOnly({ readOnly: true, readOnlyReason: "srv" }, undefined)).toEqual({
      readOnly: true,
      reason: "srv",
    });
    expect(effectiveReadOnly({ connectionId: "c1", namespace: "APP" }, roots)).toEqual({
      readOnly: false,
      reason: undefined,
    });
  });
  it("root read-only wins and overrides the reason", () => {
    expect(
      effectiveReadOnly({ connectionId: "c1", namespace: "USER", readOnly: true, readOnlyReason: "srv" }, roots),
    ).toEqual({ readOnly: true, reason: ROOT_READ_ONLY_REASON });
    expect(effectiveReadOnly({ connectionId: "c1", namespace: "USER" }, roots).readOnly).toBe(true);
  });
});

describe("shouldConfirmProd", () => {
  it("confirms in prod unless the connection is skipped this session", () => {
    const skips = createSessionSkips();
    expect(shouldConfirmProd({ environment: "prod" }, "c1", skips)).toBe(true);
    skips.skip("c1");
    expect(shouldConfirmProd({ environment: "prod" }, "c1", skips)).toBe(false);
    expect(shouldConfirmProd({ environment: "prod" }, "c2", skips)).toBe(true);
  });
  it("never confirms outside prod", () => {
    expect(shouldConfirmProd({ environment: "dev" }, "c1", createSessionSkips())).toBe(false);
    expect(shouldConfirmProd(undefined, "c1", createSessionSkips())).toBe(false);
  });
});
