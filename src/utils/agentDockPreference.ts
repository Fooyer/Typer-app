// Where the agent lives: as an editor tab ("tab") or as a docked column on the right ("right").
// Same localStorage pattern as the other *Preference.ts modules; the position also fires a window
// event so App reacts at once when Settings changes it.
export type AgentPosition = "tab" | "right";

export const AGENT_DOCK_DEFAULT_WIDTH = 420;
export const AGENT_DOCK_MIN_WIDTH = 280;
export const AGENT_DOCK_MAX_WIDTH = 900;

const POSITION_KEY = "typer.agent-position";
const WIDTH_KEY = "typer.agent-dock-width";
const OPEN_KEY = "typer.agent-dock-open";
const CHANGE_EVENT = "typer:agent-position-changed";

export function clampDockWidth(width: number): number {
  if (!Number.isFinite(width)) return AGENT_DOCK_DEFAULT_WIDTH;
  return Math.min(AGENT_DOCK_MAX_WIDTH, Math.max(AGENT_DOCK_MIN_WIDTH, Math.round(width)));
}

export function loadAgentPosition(): AgentPosition {
  try {
    return localStorage.getItem(POSITION_KEY) === "right" ? "right" : "tab";
  } catch {
    return "tab";
  }
}

export function saveAgentPosition(position: AgentPosition): void {
  try {
    localStorage.setItem(POSITION_KEY, position);
  } catch {
    // Storage unavailable: the choice only lasts until restart.
  }
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: position }));
}

export function onAgentPositionChange(listener: (position: AgentPosition) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<AgentPosition>).detail);
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}

export function loadAgentDockWidth(): number {
  try {
    const raw = localStorage.getItem(WIDTH_KEY);
    return raw === null ? AGENT_DOCK_DEFAULT_WIDTH : clampDockWidth(Number(raw));
  } catch {
    return AGENT_DOCK_DEFAULT_WIDTH;
  }
}

export function saveAgentDockWidth(width: number): void {
  try {
    localStorage.setItem(WIDTH_KEY, String(clampDockWidth(width)));
  } catch {
    // ignore
  }
}

export function loadAgentDockOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveAgentDockOpen(open: boolean): void {
  try {
    localStorage.setItem(OPEN_KEY, open ? "1" : "0");
  } catch {
    // ignore
  }
}

export interface AgentDockRoot {
  connectionId: string;
  namespace: string;
}

const ROOT_KEY = "typer.agent-dock-root";

// The root the dock was opened for, so a dock restored as open at startup has an agent to show.
export function loadAgentDockRoot(): AgentDockRoot | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(ROOT_KEY) ?? "null");
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as AgentDockRoot).connectionId === "string" &&
      typeof (parsed as AgentDockRoot).namespace === "string" &&
      (parsed as AgentDockRoot).connectionId &&
      (parsed as AgentDockRoot).namespace
    ) {
      const { connectionId, namespace } = parsed as AgentDockRoot;
      return { connectionId, namespace };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveAgentDockRoot(root: AgentDockRoot | null): void {
  try {
    if (root) localStorage.setItem(ROOT_KEY, JSON.stringify(root));
    else localStorage.removeItem(ROOT_KEY);
  } catch {
    // ignore
  }
}
