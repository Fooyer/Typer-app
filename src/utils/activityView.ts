// Activity bar views (the sidebar content) and the VS Code-like click rule. Pure, so it is testable
// without a DOM; App.tsx owns the state and the persistence goes through session.ts.
export const ACTIVITY_VIEWS = ["explorer", "search", "servers", "specs", "inspector"] as const;
export type ActivityView = (typeof ACTIVITY_VIEWS)[number];
export const DEFAULT_ACTIVITY_VIEW: ActivityView = "explorer";

export function isActivityView(value: unknown): value is ActivityView {
  return typeof value === "string" && (ACTIVITY_VIEWS as readonly string[]).includes(value);
}

export interface SidebarState {
  view: ActivityView;
  open: boolean;
}

/** Clicking the active view toggles the sidebar; clicking another view switches to it and opens. */
export function nextSidebarState(current: SidebarState, clicked: ActivityView): SidebarState {
  if (clicked === current.view) return { view: clicked, open: !current.open };
  return { view: clicked, open: true };
}
