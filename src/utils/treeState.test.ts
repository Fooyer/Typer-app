import { describe, expect, it } from "vitest";
import { buildDocumentTree } from "./documentTree";
import {
  MAX_EXPANDED_PATHS,
  foldersContainingMatches,
  loadExpandedFolders,
  matchRange,
  saveExpandedFolders,
  treeStateKey,
  type TreeStateStorage,
} from "./treeState";

function memoryStorage(initial: Record<string, string> = {}): TreeStateStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

const tree = (...names: string[]) => buildDocumentTree(names.map((name) => ({ name }) as never));

describe("treeStateKey", () => {
  it("joins connection and namespace", () => {
    expect(treeStateKey("c1", "USER")).toBe("c1|USER");
  });
});

describe("expanded folders persistence", () => {
  it("round-trips a set per key", () => {
    const storage = memoryStorage();
    saveExpandedFolders("c1|USER", new Set(["A", "A.B"]), storage);
    saveExpandedFolders("c1|PROD", new Set(["X"]), storage);
    expect(loadExpandedFolders("c1|USER", storage)).toEqual(new Set(["A", "A.B"]));
    expect(loadExpandedFolders("c1|PROD", storage)).toEqual(new Set(["X"]));
    expect(loadExpandedFolders("c2|USER", storage).size).toBe(0);
  });

  it("returns an empty set for corrupt data", () => {
    for (const raw of ["not json", "[1,2]", "null", '{"c1|USER":"oops"}', '{"c1|USER":[1,null]}']) {
      const storage = memoryStorage({ "typer.tree-expanded": raw });
      expect(loadExpandedFolders("c1|USER", storage).size).toBe(0);
    }
  });

  it("keeps only string entries from a mixed array", () => {
    const storage = memoryStorage({ "typer.tree-expanded": '{"k":["A",3,"B"]}' });
    expect(loadExpandedFolders("k", storage)).toEqual(new Set(["A", "B"]));
  });

  it("caps the stored paths", () => {
    const storage = memoryStorage();
    const big = new Set(Array.from({ length: MAX_EXPANDED_PATHS + 50 }, (_, i) => `P${i}`));
    saveExpandedFolders("k", big, storage);
    expect(loadExpandedFolders("k", storage).size).toBe(MAX_EXPANDED_PATHS);
  });

  it("removes the entry when saving an empty set", () => {
    const storage = memoryStorage();
    saveExpandedFolders("k", new Set(["A"]), storage);
    saveExpandedFolders("k", new Set(), storage);
    expect(JSON.parse(storage.data["typer.tree-expanded"])).toEqual({});
  });

  it("does not throw when storage fails", () => {
    const broken: TreeStateStorage = {
      getItem: () => {
        throw new Error("x");
      },
      setItem: () => {
        throw new Error("x");
      },
    };
    expect(loadExpandedFolders("k", broken).size).toBe(0);
    expect(() => saveExpandedFolders("k", new Set(["A"]), broken)).not.toThrow();
  });
});

describe("foldersContainingMatches", () => {
  const nodes = tree("Demo.Utils.Helper.cls", "Demo.Other.Thing.cls", "Top.cls", "a/b/page.csp");

  it("returns every ancestor folder of matching files", () => {
    const result = foldersContainingMatches(nodes, (doc) => doc === "Demo.Utils.Helper.cls");
    expect(result).toEqual(new Set(["Demo", "Demo.Utils"]));
  });

  it("returns empty when nothing matches or a root file matches", () => {
    expect(foldersContainingMatches(nodes, () => false).size).toBe(0);
    expect(foldersContainingMatches(nodes, (doc) => doc === "Top.cls").size).toBe(0);
  });
});

describe("matchRange", () => {
  it("finds a plain substring case-insensitively", () => {
    expect(matchRange("MyHelper.cls", "help")).toEqual([2, 6]);
  });

  it("uses the longest literal chunk of a glob", () => {
    expect(matchRange("Helper.cls", "*.cls")).toEqual([6, 10]);
    expect(matchRange("Helper.cls", "He*r.c?s")).toEqual([5, 8]);
  });

  it("returns null with no filter, no literal or no match", () => {
    expect(matchRange("Helper.cls", "")).toBeNull();
    expect(matchRange("Helper.cls", "  ")).toBeNull();
    expect(matchRange("Helper.cls", "*")).toBeNull();
    expect(matchRange("Helper.cls", "zzz")).toBeNull();
  });
});
