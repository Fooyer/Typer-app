import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadRecent, pushRecent, saveRecent } from "./recentCommands";

describe("recentCommands", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });

  it("pushRecent moves to front, dedupes and caps at 5", () => {
    expect(pushRecent(["a", "b"], "b")).toEqual(["b", "a"]);
    expect(pushRecent(["a", "b", "c", "d", "e"], "f")).toEqual(["f", "a", "b", "c", "d"]);
  });

  it("round-trips through storage", () => {
    saveRecent(["x", "y"]);
    expect(loadRecent()).toEqual(["x", "y"]);
  });

  it("tolerates corrupt storage", () => {
    localStorage.setItem("typer.recentCommands", "{not json");
    expect(loadRecent()).toEqual([]);
    localStorage.setItem("typer.recentCommands", JSON.stringify({ a: 1 }));
    expect(loadRecent()).toEqual([]);
    localStorage.setItem("typer.recentCommands", JSON.stringify(["a", 3, "b"]));
    expect(loadRecent()).toEqual(["a", "b"]);
  });
});
