// Remembers whether the class Inspector panel is open (same localStorage pattern as the other
// *Preference.ts modules). Off by default.
const KEY = "typer.class-inspector";

export function loadInspectorOpen(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function saveInspectorOpen(open: boolean): void {
  try {
    localStorage.setItem(KEY, open ? "1" : "0");
  } catch {
    // Storage unavailable: the panel just starts closed next time.
  }
}
