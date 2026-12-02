export interface NavItem {
  label: string;
  disabled?: boolean;
  separator?: boolean;
}

const isEnabled = (item: NavItem) => !item.separator && !item.disabled;

/** Next enabled index in direction `dir`, wrapping; `from` may be -1 (nothing focused). -1 if none. */
export function nextEnabledIndex(items: NavItem[], from: number, dir: 1 | -1): number {
  const n = items.length;
  for (let step = 1; step <= n; step++) {
    const i = from < 0 ? (dir > 0 ? step - 1 : n - step) : (((from + dir * step) % n) + n) % n;
    if (isEnabled(items[i])) return i;
  }
  return -1;
}

export const firstEnabled = (items: NavItem[]): number => nextEnabledIndex(items, -1, 1);
export const lastEnabled = (items: NavItem[]): number => nextEnabledIndex(items, -1, -1);

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Next enabled item (after `from`, wrapping) whose label starts with `letter`. -1 if none. */
export function findByFirstLetter(items: NavItem[], letter: string, from: number): number {
  const target = normalize(letter);
  const n = items.length;
  for (let step = 1; step <= n; step++) {
    const i = (((from + step) % n) + n) % n;
    if (isEnabled(items[i]) && normalize(items[i].label.trim()).startsWith(target)) return i;
  }
  return -1;
}
