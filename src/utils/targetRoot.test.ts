import { describe, expect, it } from "vitest";
import { decideTargetRoot } from "./targetRoot";

const r1 = { id: "r1", connectionId: "c1", namespace: "USER" };
const r2 = { id: "r2", connectionId: "c1", namespace: "APP" };
const r2dup = { id: "r3", connectionId: "c1", namespace: "APP" };

describe("decideTargetRoot", () => {
  it("uses the active tab's root when it has connection and namespace", () => {
    expect(decideTargetRoot({ connectionId: "c1", namespace: "APP" }, [r1, r2])).toEqual({
      kind: "use",
      connectionId: "c1",
      namespace: "APP",
    });
  });

  it("uses a tab context even when it matches no workspace root", () => {
    expect(decideTargetRoot({ connectionId: "x", namespace: "Y" }, [r1, r2])).toEqual({
      kind: "use",
      connectionId: "x",
      namespace: "Y",
    });
  });

  it("uses the only root when the tab has none", () => {
    expect(decideTargetRoot({}, [r1])).toEqual({ kind: "use", connectionId: "c1", namespace: "USER" });
    expect(decideTargetRoot(null, [r1])).toEqual({ kind: "use", connectionId: "c1", namespace: "USER" });
  });

  it("asks when there are several roots and the tab has none", () => {
    expect(decideTargetRoot({ connectionId: "c1" }, [r1, r2])).toEqual({ kind: "ask", roots: [r1, r2] });
  });

  it("ignores duplicate roots (same connection and namespace)", () => {
    expect(decideTargetRoot(null, [r2, r2dup])).toEqual({ kind: "use", connectionId: "c1", namespace: "APP" });
    expect(decideTargetRoot(null, [r1, r2, r2dup])).toEqual({ kind: "ask", roots: [r1, r2] });
  });

  it("returns none without roots or tab context", () => {
    expect(decideTargetRoot(null, [])).toEqual({ kind: "none" });
  });
});
