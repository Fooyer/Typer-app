import { describe, expect, it } from "vitest";
import {
  buildQuickOpenEntries,
  groupMatchesByRoot,
  normalizeScope,
  parseScope,
  readStoredScope,
  resolveScope,
  rootLabelFor,
  saveStoredScope,
  scopeOptions,
  type ScopeRoot,
} from "./searchScope";

const roots: ScopeRoot[] = [
  { id: "r1", connectionId: "c1", namespace: "USER" },
  { id: "r2", connectionId: "c2", namespace: "USER", label: "Prod" },
  { id: "r3", connectionId: "c1", namespace: "APP" },
];
const profiles = [
  { id: "c1", name: "DEV", host: "h", port: 1 },
  { id: "c2", name: "QA", host: "h", port: 2 },
];
const labelOf = (c: string, n: string) => rootLabelFor(c, n, roots, profiles);

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
    data,
  };
}

describe("rootLabelFor", () => {
  it("uses the root label, else Connection · NAMESPACE", () => {
    expect(labelOf("c2", "USER")).toBe("Prod");
    expect(labelOf("c1", "USER")).toBe("DEV · USER");
  });
  it("falls back to the connection id when the profile is unknown", () => {
    expect(rootLabelFor("zz", "X", [], [])).toBe("zz · X");
  });
});

describe("parseScope / normalizeScope", () => {
  it("accepts the three shapes and rejects junk", () => {
    expect(parseScope("current")).toBe("current");
    expect(parseScope("all")).toBe("all");
    expect(parseScope("root:r1")).toBe("root:r1");
    expect(parseScope("root:")).toBe("current");
    expect(parseScope("bogus")).toBe("current");
    expect(parseScope(null)).toBe("current");
    expect(parseScope(42)).toBe("current");
  });
  it("falls back to current when the remembered root is gone", () => {
    expect(normalizeScope("root:r1", roots)).toBe("root:r1");
    expect(normalizeScope("root:gone", roots)).toBe("current");
    expect(normalizeScope("all", roots)).toBe("all");
  });
});

describe("stored scope", () => {
  it("reads defensively and saves", () => {
    const storage = memoryStorage({ k: "root:r2", bad: "???" });
    expect(readStoredScope("k", storage)).toBe("root:r2");
    expect(readStoredScope("bad", storage)).toBe("current");
    expect(readStoredScope("missing", storage)).toBe("current");
    saveStoredScope("n", "all", storage);
    expect(storage.data.n).toBe("all");
  });
  it("survives a throwing storage", () => {
    const boom = {
      getItem: () => {
        throw new Error("x");
      },
      setItem: () => {
        throw new Error("x");
      },
    };
    expect(readStoredScope("k", boom)).toBe("current");
    expect(() => saveStoredScope("k", "all", boom)).not.toThrow();
  });
});

describe("scopeOptions", () => {
  it("lists current, all and each root", () => {
    const options = scopeOptions(roots, labelOf);
    expect(options.map((o) => o.value)).toEqual(["current", "all", "root:r1", "root:r2", "root:r3"]);
    expect(options[0].label).toBe("Raiz atual");
    expect(options[1].label).toBe("Todas as raízes");
    expect(options[2].label).toBe("DEV · USER");
    expect(options[3].label).toBe("Prod");
  });
});

describe("resolveScope", () => {
  const active = { connectionId: "c1", namespace: "APP" };
  it("current = the root matching the active context", () => {
    expect(resolveScope("current", roots, active, labelOf)).toEqual([
      { connectionId: "c1", namespace: "APP", label: "DEV · APP" },
    ]);
  });
  it("current outside the workspace still targets the active context", () => {
    expect(resolveScope("current", roots, { connectionId: "c9", namespace: "Z" }, labelOf)).toEqual([
      { connectionId: "c9", namespace: "Z", label: "c9 · Z" },
    ]);
  });
  it("current without any context is empty", () => {
    expect(resolveScope("current", roots, null, labelOf)).toEqual([]);
  });
  it("all = every root, deduped by connection+namespace", () => {
    const dup = [...roots, { id: "r4", connectionId: "c1", namespace: "USER" }];
    expect(resolveScope("all", dup, active, labelOf).map((t) => t.label)).toEqual([
      "DEV · USER",
      "Prod",
      "DEV · APP",
    ]);
  });
  it("root:<id> = that root; unknown id falls back to current", () => {
    expect(resolveScope("root:r2", roots, active, labelOf)).toEqual([
      { connectionId: "c2", namespace: "USER", label: "Prod" },
    ]);
    expect(resolveScope("root:nope", roots, active, labelOf)[0].label).toBe("DEV · APP");
  });
});

describe("groupMatchesByRoot", () => {
  const m = (c: string, n: string, doc: string) => ({
    connectionId: c,
    namespace: n,
    rootLabel: `${c}/${n}`,
    docName: doc,
    line: 1,
    text: "",
  });
  it("groups by connection+namespace in order of first appearance", () => {
    const groups = groupMatchesByRoot([m("a", "X", "1"), m("b", "X", "2"), m("a", "X", "3")]);
    expect(groups.map((g) => [g.rootLabel, g.matches.length])).toEqual([
      ["a/X", 2],
      ["b/X", 1],
    ]);
  });
  it("is empty for no matches", () => {
    expect(groupMatchesByRoot([])).toEqual([]);
  });
});

describe("buildQuickOpenEntries", () => {
  const targets = [
    { connectionId: "c1", namespace: "USER", label: "DEV · USER" },
    { connectionId: "c2", namespace: "USER", label: "Prod" },
    { connectionId: "c1", namespace: "APP", label: "DEV · APP" },
  ];
  const bySource = new Map<string, string[]>([
    ["c1|USER", ["A.One", "A.Two"]],
    ["c2|USER", ["A.One"]],
  ]);
  it("one entry per root with hints when several roots, and flags unloaded roots", () => {
    const { entries, unloaded } = buildQuickOpenEntries(targets, bySource);
    expect(entries.map((e) => `${e.className}@${e.hint}`)).toEqual([
      "A.One@DEV · USER",
      "A.One@Prod",
      "A.Two@DEV · USER",
    ]);
    expect(entries[1]).toMatchObject({ connectionId: "c2", namespace: "USER" });
    expect(unloaded).toEqual(["DEV · APP"]);
  });
  it("has no hint for a single root", () => {
    const { entries } = buildQuickOpenEntries([targets[0]], bySource);
    expect(entries.every((e) => e.hint === undefined)).toBe(true);
  });
});
