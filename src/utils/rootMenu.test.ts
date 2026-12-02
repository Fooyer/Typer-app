import { describe, expect, it } from "vitest";
import { buildRootMenu, flattenNamespaceItems } from "./rootMenu";

const root = { id: "r1", namespace: "USER", readOnly: false as boolean | undefined };

describe("buildRootMenu", () => {
  it("lists the actions in order", () => {
    const items = buildRootMenu({ root, missing: false, namespaces: ["USER"], loading: false });
    expect(items.map((i) => i.id)).toEqual([
      "refresh",
      "newFile",
      "newClass",
      "export",
      "namespace",
      "readOnly",
      "remove",
    ]);
    expect(items.every((i) => !i.disabled)).toBe(true);
  });

  it("checks read-only only when the root is read-only", () => {
    const off = buildRootMenu({ root, missing: false, namespaces: [], loading: false });
    expect(off.find((i) => i.id === "readOnly")?.checked).toBe(false);
    const on = buildRootMenu({
      root: { ...root, readOnly: true },
      missing: false,
      namespaces: [],
      loading: false,
    });
    expect(on.find((i) => i.id === "readOnly")?.checked).toBe(true);
  });

  it("disables everything but remove when the connection is missing", () => {
    const items = buildRootMenu({ root, missing: true, namespaces: ["USER"], loading: false });
    for (const item of items) expect(!!item.disabled).toBe(item.id !== "remove");
  });
});

describe("flattenNamespaceItems", () => {
  it("marks the current namespace", () => {
    const items = flattenNamespaceItems({ namespaces: ["A", "USER"], current: "USER", loading: false });
    expect(items).toEqual([
      { id: "ns:A", label: "A", checked: false, namespace: "A" },
      { id: "ns:USER", label: "USER", checked: true, namespace: "USER" },
    ]);
  });

  it("shows a loading placeholder while pending", () => {
    const items = flattenNamespaceItems({ namespaces: [], current: "USER", loading: true });
    expect(items).toEqual([{ id: "ns:loading", label: "Carregando…", disabled: true }]);
  });

  it("shows a disabled empty state when none", () => {
    const items = flattenNamespaceItems({ namespaces: [], current: "USER", loading: false });
    expect(items).toEqual([{ id: "ns:empty", label: "Nenhum namespace", disabled: true }]);
  });
});
