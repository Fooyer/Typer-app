import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SESSION,
  SESSION_STORAGE_KEY,
  createSessionSaver,
  loadSession,
  parseSession,
  saveSession,
  serializeSession,
  type SessionState,
  type SessionStorageLike,
} from "./session";

function memoryStorage(initial: Record<string, string> = {}): SessionStorageLike & {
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

const sample: SessionState = {
  version: 1,
  sidebarWidth: 320,
  sidebarOpen: false,
  outputHeight: 250,
  outputOpen: false,
  tabs: [
    { kind: "code", connectionId: "c1", namespace: "USER", docName: "A.B.cls" },
    { kind: "spec", path: "C:\\specs\\a.md" },
    { kind: "sql", query: "SELECT 1" },
  ],
  activeIndex: 1,
  activeView: "servers",
};

describe("activeView", () => {
  it("falls back to explorer for old sessions without it", () => {
    const { activeView: _omit, ...old } = sample;
    expect(parseSession(JSON.stringify(old)).activeView).toBe("explorer");
  });

  it("falls back to explorer for an unknown value", () => {
    expect(parseSession(JSON.stringify({ ...sample, activeView: "nope" })).activeView).toBe("explorer");
  });

  it("keeps a valid value", () => {
    expect(parseSession(JSON.stringify({ ...sample, activeView: "search" })).activeView).toBe("search");
  });
});

describe("serializeSession / parseSession", () => {
  it("round-trips a valid session", () => {
    expect(parseSession(serializeSession(sample))).toEqual(sample);
  });

  it("returns the default for null, empty, corrupt or non-object JSON", () => {
    expect(parseSession(null)).toEqual(DEFAULT_SESSION);
    expect(parseSession("")).toEqual(DEFAULT_SESSION);
    expect(parseSession("{not json")).toEqual(DEFAULT_SESSION);
    expect(parseSession("42")).toEqual(DEFAULT_SESSION);
    expect(parseSession("null")).toEqual(DEFAULT_SESSION);
  });

  it("returns the default for an unknown version", () => {
    expect(parseSession(JSON.stringify({ ...sample, version: 99 }))).toEqual(DEFAULT_SESSION);
    expect(parseSession(JSON.stringify({ ...sample, version: undefined }))).toEqual(DEFAULT_SESSION);
  });

  it("clamps sizes into sane ranges", () => {
    const high = parseSession(JSON.stringify({ ...sample, sidebarWidth: 99999, outputHeight: 99999 }));
    expect(high.sidebarWidth).toBe(600);
    expect(high.outputHeight).toBe(600);
    const low = parseSession(JSON.stringify({ ...sample, sidebarWidth: 1, outputHeight: -5 }));
    expect(low.sidebarWidth).toBe(180);
    expect(low.outputHeight).toBe(80);
  });

  it("falls back per field when types are wrong", () => {
    const parsed = parseSession(
      JSON.stringify({
        version: 1,
        sidebarWidth: "wide",
        sidebarOpen: "yes",
        outputHeight: null,
        outputOpen: 1,
        tabs: "nope",
        activeIndex: "0",
      }),
    );
    expect(parsed).toEqual(DEFAULT_SESSION);
  });

  it("drops malformed and unknown tabs and keeps the valid ones", () => {
    const parsed = parseSession(
      JSON.stringify({
        ...sample,
        tabs: [
          { kind: "code", connectionId: "c1", namespace: "USER", docName: "X.cls" },
          { kind: "code", connectionId: "c1", namespace: "USER" },
          { kind: "spec" },
          { kind: "agent", connectionId: "c1" },
          null,
          "str",
          { kind: "sql", query: 5 },
          { kind: "sql", query: "SELECT 2" },
        ],
        activeIndex: 0,
      }),
    );
    expect(parsed.tabs).toEqual([
      { kind: "code", connectionId: "c1", namespace: "USER", docName: "X.cls" },
      { kind: "sql", query: "SELECT 2" },
    ]);
    expect(parsed.activeIndex).toBe(0);
  });

  it("keeps the root of a sql tab and still loads old sql tabs without one", () => {
    const parsed = parseSession(
      JSON.stringify({
        ...sample,
        tabs: [
          { kind: "sql", query: "A", connectionId: "c1", namespace: "USER" },
          { kind: "sql", query: "B", connectionId: "c1" },
          { kind: "sql", query: "C" },
        ],
        activeIndex: 0,
      }),
    );
    expect(parsed.tabs).toEqual([
      { kind: "sql", query: "A", connectionId: "c1", namespace: "USER" },
      { kind: "sql", query: "B" },
      { kind: "sql", query: "C" },
    ]);
  });

  it("nulls an activeIndex that is out of range", () => {
    expect(parseSession(JSON.stringify({ ...sample, activeIndex: 3 })).activeIndex).toBeNull();
    expect(parseSession(JSON.stringify({ ...sample, activeIndex: -1 })).activeIndex).toBeNull();
    expect(parseSession(JSON.stringify({ ...sample, activeIndex: 1.5 })).activeIndex).toBeNull();
  });

  it("caps the number of tabs", () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ kind: "spec", path: `/p/${i}` }));
    expect(parseSession(JSON.stringify({ ...sample, tabs: many, activeIndex: null })).tabs.length).toBeLessThan(500);
  });
});

describe("loadSession / saveSession", () => {
  it("returns the default when nothing is stored", () => {
    expect(loadSession(memoryStorage())).toEqual(DEFAULT_SESSION);
  });

  it("saves and loads", () => {
    const storage = memoryStorage();
    saveSession(sample, storage);
    expect(storage.data[SESSION_STORAGE_KEY]).toBeDefined();
    expect(loadSession(storage)).toEqual(sample);
  });

  it("loads the default from corrupt storage", () => {
    expect(loadSession(memoryStorage({ [SESSION_STORAGE_KEY]: "}{" }))).toEqual(DEFAULT_SESSION);
  });

  it("never throws when storage throws", () => {
    const broken: SessionStorageLike = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(loadSession(broken)).toEqual(DEFAULT_SESSION);
    expect(() => saveSession(sample, broken)).not.toThrow();
  });
});

describe("createSessionSaver", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("debounces: only the last state is written", () => {
    const storage = memoryStorage();
    const saver = createSessionSaver(300, storage);
    saver.schedule({ ...sample, sidebarWidth: 200 });
    saver.schedule({ ...sample, sidebarWidth: 250 });
    saver.schedule({ ...sample, sidebarWidth: 300 });
    expect(storage.data[SESSION_STORAGE_KEY]).toBeUndefined();
    vi.advanceTimersByTime(299);
    expect(storage.data[SESSION_STORAGE_KEY]).toBeUndefined();
    vi.advanceTimersByTime(1);
    expect(loadSession(storage).sidebarWidth).toBe(300);
  });

  it("flush writes the pending state immediately and only once", () => {
    const storage = memoryStorage();
    const setItem = vi.spyOn(storage, "setItem");
    const saver = createSessionSaver(300, storage);
    saver.schedule(sample);
    saver.flush();
    expect(loadSession(storage)).toEqual(sample);
    vi.advanceTimersByTime(1000);
    expect(setItem).toHaveBeenCalledTimes(1);
  });

  it("flush with nothing pending writes nothing", () => {
    const storage = memoryStorage();
    createSessionSaver(300, storage).flush();
    expect(storage.data[SESSION_STORAGE_KEY]).toBeUndefined();
  });

  it("cancel drops the pending write", () => {
    const storage = memoryStorage();
    const saver = createSessionSaver(300, storage);
    saver.schedule(sample);
    saver.cancel();
    vi.advanceTimersByTime(1000);
    expect(storage.data[SESSION_STORAGE_KEY]).toBeUndefined();
  });
});
