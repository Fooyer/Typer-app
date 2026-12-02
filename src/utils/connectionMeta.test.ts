import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONNECTION_META_KEY,
  environmentColor,
  environmentLabel,
  getConnectionMeta,
  isHexColor,
  readableTextColor,
  removeConnectionMeta,
  setConnectionMeta,
  subscribeConnectionMeta,
} from "./connectionMeta";

function stubStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => (key in data ? data[key] : null),
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
    removeItem: (key: string) => {
      delete data[key];
    },
  });
  return data;
}

describe("connectionMeta", () => {
  beforeEach(() => {
    stubStorage();
  });

  it("returns undefined for unknown connections", () => {
    expect(getConnectionMeta("a")).toBeUndefined();
  });

  it("round-trips environment and color per connection id", () => {
    setConnectionMeta("a", { environment: "prod", color: "#ff0000" });
    setConnectionMeta("b", { environment: "test" });
    expect(getConnectionMeta("a")).toEqual({ environment: "prod", color: "#ff0000" });
    expect(getConnectionMeta("b")).toEqual({ environment: "test" });
  });

  it("drops an invalid color when saving", () => {
    setConnectionMeta("a", { environment: "dev", color: "red" });
    expect(getConnectionMeta("a")).toEqual({ environment: "dev" });
  });

  it("removes one connection without touching the others", () => {
    setConnectionMeta("a", { environment: "prod" });
    setConnectionMeta("b", { environment: "dev" });
    removeConnectionMeta("a");
    expect(getConnectionMeta("a")).toBeUndefined();
    expect(getConnectionMeta("b")).toEqual({ environment: "dev" });
  });

  it("falls back safely on malformed JSON or wrong shapes", () => {
    stubStorage({ [CONNECTION_META_KEY]: "{not json" });
    expect(getConnectionMeta("a")).toBeUndefined();
    stubStorage({ [CONNECTION_META_KEY]: "[1,2]" });
    expect(getConnectionMeta("a")).toBeUndefined();
    // and can still write afterwards
    setConnectionMeta("a", { environment: "dev" });
    expect(getConnectionMeta("a")).toEqual({ environment: "dev" });
  });

  it("ignores entries with an unknown environment and sanitizes bad colors", () => {
    stubStorage({
      [CONNECTION_META_KEY]: JSON.stringify({
        a: { environment: "staging" },
        b: { environment: "prod", color: "javascript:x" },
        c: "oops",
      }),
    });
    expect(getConnectionMeta("a")).toBeUndefined();
    expect(getConnectionMeta("b")).toEqual({ environment: "prod" });
    expect(getConnectionMeta("c")).toBeUndefined();
  });

  it("does not throw when storage is unavailable", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(getConnectionMeta("a")).toBeUndefined();
    expect(() => setConnectionMeta("a", { environment: "dev" })).not.toThrow();
    expect(() => removeConnectionMeta("a")).not.toThrow();
  });

  it("notifies subscribers on set and remove, and stops after unsubscribe", () => {
    const listener = vi.fn();
    const off = subscribeConnectionMeta(listener);
    setConnectionMeta("a", { environment: "dev" });
    removeConnectionMeta("a");
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    setConnectionMeta("a", { environment: "dev" });
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("environment helpers", () => {
  it("labels environments", () => {
    expect(environmentLabel("dev")).toBe("DEV");
    expect(environmentLabel("test")).toBe("TEST");
    expect(environmentLabel("prod")).toBe("PROD");
  });

  it("uses the custom color, else a default per environment", () => {
    expect(environmentColor({ environment: "prod", color: "#123456" })).toBe("#123456");
    const defaults = (["dev", "test", "prod"] as const).map((e) => environmentColor({ environment: e }));
    expect(new Set(defaults).size).toBe(3);
    expect(defaults.every(isHexColor)).toBe(true);
  });

  it("validates hex colors", () => {
    expect(isHexColor("#fff")).toBe(true);
    expect(isHexColor("#A1b2C3")).toBe(true);
    expect(isHexColor("#ffff")).toBe(false);
    expect(isHexColor("fff")).toBe(false);
    expect(isHexColor("")).toBe(false);
  });

  it("picks readable text color", () => {
    expect(readableTextColor("#ffffff")).toBe("#000000");
    expect(readableTextColor("#000")).toBe("#ffffff");
    expect(readableTextColor("#dc2626")).toBe("#ffffff");
    expect(readableTextColor("#f59e0b")).toBe("#000000");
  });
});
