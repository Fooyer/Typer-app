import { describe, expect, it } from "vitest";
import { ACTIVITY_VIEWS, DEFAULT_ACTIVITY_VIEW, isActivityView, nextSidebarState } from "./activityView";

describe("isActivityView", () => {
  it("accepts the five views", () => {
    for (const view of ["explorer", "search", "servers", "specs", "inspector"]) expect(isActivityView(view)).toBe(true);
    expect(ACTIVITY_VIEWS).toHaveLength(5);
  });

  it("rejects anything else", () => {
    for (const bad of ["", "Explorer", "connections", null, undefined, 3, {}]) {
      expect(isActivityView(bad)).toBe(false);
    }
  });

  it("defaults to explorer", () => {
    expect(DEFAULT_ACTIVITY_VIEW).toBe("explorer");
  });
});

describe("nextSidebarState", () => {
  it("closes the sidebar when the active view is clicked while open", () => {
    expect(nextSidebarState({ view: "search", open: true }, "search")).toEqual({ view: "search", open: false });
  });

  it("reopens the sidebar when the active view is clicked while closed", () => {
    expect(nextSidebarState({ view: "search", open: false }, "search")).toEqual({ view: "search", open: true });
  });

  it("switches view and opens when another view is clicked", () => {
    expect(nextSidebarState({ view: "explorer", open: true }, "servers")).toEqual({ view: "servers", open: true });
    expect(nextSidebarState({ view: "explorer", open: false }, "specs")).toEqual({ view: "specs", open: true });
  });
});
