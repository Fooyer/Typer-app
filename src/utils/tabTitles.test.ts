import { describe, expect, it } from "vitest";
import { computeTabTitles, type TabTitleInput, type TabTitleLookups } from "./tabTitles";

const names: Record<string, string> = { c1: "Dev Server", c2: "Prod Server" };
const lookups = (labels: Record<string, string> = {}): TabTitleLookups => ({
  rootLabel: (c, ns) => labels[`${c}|${ns}`],
  connectionName: (c) => names[c],
});

const tab = (id: string, docName: string | undefined, connectionId?: string, namespace?: string): TabTitleInput => ({
  id,
  title: docName ?? id,
  docName,
  connectionId,
  namespace,
});

describe("computeTabTitles", () => {
  it("keeps plain titles when docNames are unique", () => {
    const out = computeTabTitles([tab("a", "User.A.cls", "c1", "USER"), tab("b", "User.B.cls", "c2", "USER")], lookups());
    expect(out.get("a")?.title).toBe("User.A.cls");
    expect(out.get("b")?.title).toBe("User.B.cls");
  });

  it("does not suffix the same doc opened twice on the same connection and namespace", () => {
    const out = computeTabTitles([tab("a", "User.A.cls", "c1", "USER"), tab("b", "User.A.cls", "c1", "USER")], lookups());
    expect(out.get("a")?.title).toBe("User.A.cls");
  });

  it("gives tabs without a connection a plain title and no tooltip", () => {
    const out = computeTabTitles([tab("w", undefined), tab("s", "User.A.cls")], lookups());
    expect(out.get("w")).toEqual({ title: "w" });
    expect(out.get("s")).toEqual({ title: "User.A.cls" });
  });

  it("uses the root label when present", () => {
    const out = computeTabTitles(
      [tab("a", "User.A.cls", "c1", "USER"), tab("b", "User.A.cls", "c2", "USER")],
      lookups({ "c1|USER": "DEV" }),
    );
    expect(out.get("a")?.title).toBe("User.A.cls — DEV");
    expect(out.get("b")?.title).toBe("User.A.cls — Prod Server");
  });

  it("uses the namespace when namespaces differ", () => {
    const out = computeTabTitles([tab("a", "User.A.cls", "c1", "USER"), tab("b", "User.A.cls", "c1", "TEST")], lookups());
    expect(out.get("a")?.title).toBe("User.A.cls — USER");
    expect(out.get("b")?.title).toBe("User.A.cls — TEST");
  });

  it("uses the connection name when only the connection differs", () => {
    const out = computeTabTitles([tab("a", "User.A.cls", "c1", "USER"), tab("b", "User.A.cls", "c2", "USER")], lookups());
    expect(out.get("a")?.title).toBe("User.A.cls — Dev Server");
    expect(out.get("b")?.title).toBe("User.A.cls — Prod Server");
  });

  it("prefers the namespace when it alone distinguishes, even if connections differ too", () => {
    const out = computeTabTitles([tab("a", "User.A.cls", "c1", "USER"), tab("b", "User.A.cls", "c2", "TEST")], lookups());
    expect(out.get("a")?.title).toBe("User.A.cls — USER");
  });

  it("falls back to connection · NAMESPACE when neither alone distinguishes", () => {
    const out = computeTabTitles(
      [
        tab("a", "User.A.cls", "c1", "USER"),
        tab("b", "User.A.cls", "c2", "USER"),
        tab("c", "User.A.cls", "c2", "TEST"),
      ],
      lookups(),
    );
    expect(out.get("a")?.title).toBe("User.A.cls — Dev Server · USER");
    expect(out.get("c")?.title).toBe("User.A.cls — Prod Server · TEST");
  });

  it("puts connection · NAMESPACE in the tooltip of server tabs", () => {
    const out = computeTabTitles([tab("a", "User.A.cls", "c1", "USER")], lookups());
    expect(out.get("a")?.tooltip).toBe("Dev Server · USER");
  });

  it("falls back to the connection id when the name is unknown", () => {
    const out = computeTabTitles([tab("a", "X.cls", "zz", "USER"), tab("b", "X.cls", "yy", "USER")], lookups());
    expect(out.get("a")?.title).toBe("X.cls — zz");
  });
});
