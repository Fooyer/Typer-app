import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AGENT_DOCK_DEFAULT_WIDTH,
  AGENT_DOCK_MAX_WIDTH,
  AGENT_DOCK_MIN_WIDTH,
  clampDockWidth,
  loadAgentDockOpen,
  loadAgentDockRoot,
  saveAgentDockRoot,
  loadAgentDockWidth,
  loadAgentPosition,
  onAgentPositionChange,
  saveAgentDockOpen,
  saveAgentDockWidth,
  saveAgentPosition,
} from "./agentDockPreference";

function installStorage() {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
  const listeners = new Map<string, Set<(e: Event) => void>>();
  vi.stubGlobal("window", {
    addEventListener: (t: string, l: (e: Event) => void) => {
      if (!listeners.has(t)) listeners.set(t, new Set());
      listeners.get(t)!.add(l);
    },
    removeEventListener: (t: string, l: (e: Event) => void) => listeners.get(t)?.delete(l),
    dispatchEvent: (e: Event) => {
      listeners.get(e.type)?.forEach((l) => l(e));
      return true;
    },
  });
  vi.stubGlobal(
    "CustomEvent",
    class {
      type: string;
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
  );
  return data;
}

describe("agentDockPreference", () => {
  let data: Map<string, string>;
  beforeEach(() => {
    data = installStorage();
  });

  it("defaults to tab / closed / default width", () => {
    expect(loadAgentPosition()).toBe("tab");
    expect(loadAgentDockOpen()).toBe(false);
    expect(loadAgentDockWidth()).toBe(AGENT_DOCK_DEFAULT_WIDTH);
  });

  it("round-trips the position and ignores garbage", () => {
    saveAgentPosition("right");
    expect(loadAgentPosition()).toBe("right");
    data.set("typer.agent-position", "bottom");
    expect(loadAgentPosition()).toBe("tab");
  });

  it("round-trips the open flag", () => {
    saveAgentDockOpen(true);
    expect(loadAgentDockOpen()).toBe(true);
    saveAgentDockOpen(false);
    expect(loadAgentDockOpen()).toBe(false);
  });

  it("clamps the width", () => {
    expect(clampDockWidth(10)).toBe(AGENT_DOCK_MIN_WIDTH);
    expect(clampDockWidth(99999)).toBe(AGENT_DOCK_MAX_WIDTH);
    expect(clampDockWidth(500)).toBe(500);
    expect(clampDockWidth(Number.NaN)).toBe(AGENT_DOCK_DEFAULT_WIDTH);
    saveAgentDockWidth(99999);
    expect(loadAgentDockWidth()).toBe(AGENT_DOCK_MAX_WIDTH);
    data.set("typer.agent-dock-width", "abc");
    expect(loadAgentDockWidth()).toBe(AGENT_DOCK_DEFAULT_WIDTH);
  });

  it("notifies position listeners until unsubscribed", () => {
    const seen: string[] = [];
    const off = onAgentPositionChange((p) => seen.push(p));
    saveAgentPosition("right");
    off();
    saveAgentPosition("tab");
    expect(seen).toEqual(["right"]);
  });

  it("persists the dock root and rejects malformed values", () => {
    expect(loadAgentDockRoot()).toBeNull();
    saveAgentDockRoot({ connectionId: "c1", namespace: "USER" });
    expect(loadAgentDockRoot()).toEqual({ connectionId: "c1", namespace: "USER" });
    saveAgentDockRoot(null);
    expect(loadAgentDockRoot()).toBeNull();
    localStorage.setItem("typer.agent-dock-root", '{"connectionId":1}');
    expect(loadAgentDockRoot()).toBeNull();
    localStorage.setItem("typer.agent-dock-root", "not json");
    expect(loadAgentDockRoot()).toBeNull();
  });
});
