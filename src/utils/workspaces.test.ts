import { describe, expect, it } from "vitest";
import {
  activeWorkspace,
  addRoot,
  createWorkspace,
  deleteWorkspace,
  lastConnectionFromSession,
  loadWorkspaces,
  migrateWorkspaces,
  parseWorkspaces,
  pruneConnections,
  removeRoot,
  renameWorkspace,
  saveWorkspaces,
  setActiveWorkspace,
  updateRoot,
  WORKSPACES_KEY,
  type WorkspaceState,
} from "./workspaces";
import { DEFAULT_SESSION } from "./session";

function counter(prefix = "id") {
  let n = 0;
  return () => `${prefix}${++n}`;
}

function memoryStorage(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(WORKSPACES_KEY, initial);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

const base: WorkspaceState = {
  activeId: "w1",
  workspaces: [
    { id: "w1", name: "A", roots: [{ id: "r1", connectionId: "c1", namespace: "USER" }] },
    { id: "w2", name: "B", roots: [] },
  ],
};

describe("workspace CRUD", () => {
  it("createWorkspace appends and activates, trimming the name", () => {
    const next = createWorkspace(base, "  Novo  ", counter("n"));
    expect(next.workspaces).toHaveLength(3);
    expect(next.workspaces[2]).toEqual({ id: "n1", name: "Novo", roots: [] });
    expect(next.activeId).toBe("n1");
    expect(base.workspaces).toHaveLength(2);
  });

  it("createWorkspace ignores empty names", () => {
    expect(createWorkspace(base, "   ", counter())).toBe(base);
  });

  it("renameWorkspace renames, ignores empty/unknown", () => {
    expect(renameWorkspace(base, "w2", " Z ").workspaces[1].name).toBe("Z");
    expect(renameWorkspace(base, "w2", " ")).toBe(base);
    expect(renameWorkspace(base, "nope", "Z")).toBe(base);
  });

  it("deleteWorkspace refuses to delete the last one", () => {
    const single: WorkspaceState = { activeId: "w2", workspaces: [base.workspaces[1]] };
    expect(deleteWorkspace(single, "w2")).toBe(single);
  });

  it("deleteWorkspace keeps active when deleting another", () => {
    const next = deleteWorkspace(base, "w2");
    expect(next.workspaces.map((w) => w.id)).toEqual(["w1"]);
    expect(next.activeId).toBe("w1");
  });

  it("deleting the active one picks the previous neighbour, or the next if first", () => {
    const three: WorkspaceState = {
      activeId: "b",
      workspaces: [
        { id: "a", name: "a", roots: [] },
        { id: "b", name: "b", roots: [] },
        { id: "c", name: "c", roots: [] },
      ],
    };
    expect(deleteWorkspace(three, "b").activeId).toBe("a");
    expect(deleteWorkspace({ ...three, activeId: "a" }, "a").activeId).toBe("b");
  });

  it("setActiveWorkspace only accepts existing ids", () => {
    expect(setActiveWorkspace(base, "w2").activeId).toBe("w2");
    expect(setActiveWorkspace(base, "nope")).toBe(base);
  });

  it("activeWorkspace returns the active one, falling back to the first", () => {
    expect(activeWorkspace(base).id).toBe("w1");
    expect(activeWorkspace({ ...base, activeId: "zzz" }).id).toBe("w1");
  });
});

describe("roots", () => {
  it("addRoot adds to the given workspace", () => {
    const next = addRoot(base, "w2", { connectionId: "c2", namespace: "APP", label: "x" }, counter("r"));
    expect(next.workspaces[1].roots).toEqual([{ id: "r1", connectionId: "c2", namespace: "APP", label: "x" }]);
    expect(base.workspaces[1].roots).toHaveLength(0);
  });

  it("addRoot rejects duplicate connection+namespace in the same workspace only", () => {
    expect(addRoot(base, "w1", { connectionId: "c1", namespace: "USER" }, counter())).toBe(base);
    const other = addRoot(base, "w2", { connectionId: "c1", namespace: "USER" }, counter());
    expect(other.workspaces[1].roots).toHaveLength(1);
    const diffNs = addRoot(base, "w1", { connectionId: "c1", namespace: "APP" }, counter());
    expect(diffNs.workspaces[0].roots).toHaveLength(2);
  });

  it("addRoot ignores unknown workspace and empty fields", () => {
    expect(addRoot(base, "nope", { connectionId: "c", namespace: "N" }, counter())).toBe(base);
    expect(addRoot(base, "w2", { connectionId: "", namespace: "N" }, counter())).toBe(base);
    expect(addRoot(base, "w2", { connectionId: "c", namespace: "" }, counter())).toBe(base);
  });

  it("removeRoot removes it", () => {
    const next = removeRoot(base, "w1", "r1");
    expect(next.workspaces[0].roots).toEqual([]);
    expect(removeRoot(base, "w1", "nope")).toBe(base);
  });

  it("updateRoot patches label, readOnly and namespace", () => {
    const next = updateRoot(base, "w1", "r1", { label: "Dev", readOnly: true, namespace: "APP" });
    expect(next.workspaces[0].roots[0]).toEqual({
      id: "r1",
      connectionId: "c1",
      namespace: "APP",
      label: "Dev",
      readOnly: true,
    });
    expect(base.workspaces[0].roots[0].readOnly).toBeUndefined();
  });

  it("updateRoot refuses a namespace change that would duplicate another root", () => {
    const two = addRoot(base, "w1", { connectionId: "c1", namespace: "APP" }, counter("x"));
    expect(updateRoot(two, "w1", "r1", { namespace: "APP" })).toBe(two);
  });

  it("updateRoot with empty label clears it; readOnly false clears the flag", () => {
    const set = updateRoot(base, "w1", "r1", { label: "L", readOnly: true });
    const cleared = updateRoot(set, "w1", "r1", { label: "", readOnly: false });
    expect(cleared.workspaces[0].roots[0]).toEqual({ id: "r1", connectionId: "c1", namespace: "USER" });
  });

  it("pruneConnections drops roots of missing connections, keeping workspaces", () => {
    const next = pruneConnections(base, ["c9"]);
    expect(next.workspaces).toHaveLength(2);
    expect(next.workspaces[0].roots).toEqual([]);
    expect(pruneConnections(base, ["c1"])).toBe(base);
  });
});

describe("migration", () => {
  it("creates an empty Padrão workspace without a last connection", () => {
    expect(migrateWorkspaces(null, counter("m"))).toEqual({
      activeId: "m1",
      workspaces: [{ id: "m1", name: "Padrão", roots: [] }],
    });
  });

  it("adds the last connection as a root", () => {
    const s = migrateWorkspaces({ connectionId: "c1", namespace: "USER" }, counter("m"));
    expect(s.workspaces[0].roots).toEqual([{ id: "m2", connectionId: "c1", namespace: "USER" }]);
  });

  it("lastConnectionFromSession prefers the active code tab, else the last code tab", () => {
    const tabs = [
      { kind: "code" as const, connectionId: "c1", namespace: "A", docName: "x.cls" },
      { kind: "spec" as const, path: "p" },
      { kind: "code" as const, connectionId: "c2", namespace: "B", docName: "y.cls" },
      { kind: "sql" as const, query: "" },
    ];
    expect(lastConnectionFromSession({ ...DEFAULT_SESSION, tabs, activeIndex: 0 })).toEqual({
      connectionId: "c1",
      namespace: "A",
    });
    expect(lastConnectionFromSession({ ...DEFAULT_SESSION, tabs, activeIndex: 3 })).toEqual({
      connectionId: "c2",
      namespace: "B",
    });
    expect(lastConnectionFromSession(DEFAULT_SESSION)).toBeNull();
  });
});

describe("parse / load / save", () => {
  it("round-trips through storage", () => {
    const storage = memoryStorage();
    saveWorkspaces(base, storage);
    expect(loadWorkspaces({ storage })).toEqual(base);
  });

  it("falls back to migration on missing, malformed or invalid data", () => {
    for (const raw of [undefined, "{oops", "null", "[]", JSON.stringify({ workspaces: [] }), '"x"']) {
      const s = loadWorkspaces({ storage: memoryStorage(raw), idGen: counter("m") });
      expect(s.workspaces).toHaveLength(1);
      expect(s.workspaces[0].name).toBe("Padrão");
      expect(s.activeId).toBe(s.workspaces[0].id);
    }
  });

  it("migration uses the provided last session", () => {
    const s = loadWorkspaces({
      storage: memoryStorage(),
      idGen: counter("m"),
      lastSession: { connectionId: "c1", namespace: "N" },
    });
    expect(s.workspaces[0].roots).toHaveLength(1);
  });

  it("works with unavailable storage", () => {
    expect(loadWorkspaces({ storage: null }).workspaces).toHaveLength(1);
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(loadWorkspaces({ storage: throwing }).workspaces).toHaveLength(1);
    expect(() => saveWorkspaces(base, throwing)).not.toThrow();
    expect(() => saveWorkspaces(base, null)).not.toThrow();
  });

  it("sanitizes: drops invalid roots/workspaces, dedupes ids and roots, fixes activeId", () => {
    const raw = {
      activeId: "ghost",
      workspaces: [
        {
          id: "w1",
          name: "A",
          roots: [
            { id: "r1", connectionId: "c1", namespace: "N", label: "L", readOnly: true, extra: 1 },
            { id: "r2", connectionId: "c1", namespace: "N" }, // duplicate
            { id: "r3", connectionId: "", namespace: "N" },
            { connectionId: "c2", namespace: "M" }, // missing id -> generated
            "junk",
          ],
        },
        { id: "w1", name: "dup id", roots: [] },
        { id: "w3", name: "", roots: [] },
        { name: "no id", roots: [] },
        null,
      ],
    };
    const s = parseWorkspaces(JSON.stringify(raw), counter("g"))!;
    expect(s.workspaces.map((w) => w.name)).toEqual(["A"]);
    expect(s.workspaces[0].roots).toEqual([
      { id: "r1", connectionId: "c1", namespace: "N", label: "L", readOnly: true },
      { id: "g1", connectionId: "c2", namespace: "M" },
    ]);
    expect(s.activeId).toBe("w1");
  });
});
