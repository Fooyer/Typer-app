export type KeyEventLike = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
>;

const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph", "OS"]);

const NAMED_KEYS: Record<string, string> = {
  tab: "Tab",
  enter: "Enter",
  return: "Enter",
  escape: "Escape",
  esc: "Escape",
  arrowup: "ArrowUp",
  arrowdown: "ArrowDown",
  arrowleft: "ArrowLeft",
  arrowright: "ArrowRight",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  home: "Home",
  end: "End",
  space: "Space",
  " ": "Space",
};

function normalizeKey(key: string): string {
  const lower = key.toLowerCase();
  if (NAMED_KEYS[lower]) return NAMED_KEYS[lower];
  if (/^f([1-9]|1[0-2])$/.test(lower)) return lower.toUpperCase();
  return key.length === 1 ? key.toUpperCase() : key;
}

function compose(ctrl: boolean, alt: boolean, shift: boolean, key: string): string {
  return [ctrl && "Ctrl", alt && "Alt", shift && "Shift", normalizeKey(key)]
    .filter(Boolean)
    .join("+");
}

export function normalizeShortcut(s: string): string {
  const parts = s
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  let ctrl = false;
  let alt = false;
  let shift = false;
  let key = "";
  for (const p of parts) {
    switch (p.toLowerCase()) {
      case "ctrl":
      case "control":
      case "cmd":
      case "command":
      case "meta":
        ctrl = true;
        break;
      case "alt":
      case "option":
        alt = true;
        break;
      case "shift":
        shift = true;
        break;
      default:
        key = p;
    }
  }
  return compose(ctrl, alt, shift, key);
}

export function eventToShortcut(e: KeyEventLike): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  return compose(e.ctrlKey || e.metaKey, e.altKey, e.shiftKey, e.key);
}

export function matchesShortcut(e: KeyEventLike, shortcut: string): boolean {
  const s = eventToShortcut(e);
  return s !== null && s === normalizeShortcut(shortcut);
}
