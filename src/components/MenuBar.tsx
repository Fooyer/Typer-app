import { Check, ChevronRight } from "lucide-react";
import { Icon } from "./Icon";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { findByFirstLetter, firstEnabled, lastEnabled, nextEnabledIndex } from "../utils/menuNav";

export interface MenuItem {
  label: string;
  onSelect?: () => void;
  checked?: boolean;
  disabled?: boolean;
  shortcut?: string;
  submenu?: MenuItem[];
  separator?: boolean;
}

export interface MenuDef {
  label: string;
  items: MenuItem[];
}

interface MenuBarProps {
  menus: MenuDef[];
}

type FocusTarget = "first" | "last" | null;

function MenuBar({ menus }: MenuBarProps) {
  const [openMenu, setOpenMenu] = useState<number | null>(null);
  const [openFocus, setOpenFocus] = useState<FocusTarget>(null);
  const [focusedTop, setFocusedTop] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(false);
  const restoreRef = useRef<HTMLElement | null>(null);

  const focusTop = useCallback((index: number) => {
    setFocusedTop(index);
    barRef.current?.querySelectorAll<HTMLElement>(":scope > .menu-bar-item > .menu-bar-label")[index]?.focus();
  }, []);

  const leaveBar = useCallback((restore: boolean) => {
    const target = restoreRef.current;
    activeRef.current = false;
    restoreRef.current = null;
    setOpenMenu(null);
    setOpenFocus(null);
    if (restore && target && target.isConnected) target.focus();
  }, []);

  // Alt pressed and released alone toggles keyboard focus on the bar.
  // Capture phase on window so it also works while Monaco has focus.
  useEffect(() => {
    let altAlone = false;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      altAlone = event.key === "Alt" && !event.ctrlKey && !event.shiftKey && !event.metaKey && (altAlone || !event.repeat);
    };
    const onKeyUp = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Alt") return;
      const wasAlone = altAlone;
      altAlone = false;
      if (!wasAlone) return;
      event.preventDefault();
      if (activeRef.current) {
        leaveBar(true);
        return;
      }
      const active = document.activeElement;
      restoreRef.current = active instanceof HTMLElement && !barRef.current?.contains(active) ? active : null;
      activeRef.current = true;
      focusTop(0);
    };
    const onMouseDown = () => {
      altAlone = false;
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("mousedown", onMouseDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("mousedown", onMouseDown, true);
    };
  }, [focusTop, leaveBar]);

  useEffect(() => {
    if (openMenu === null) return;
    const close = () => setOpenMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [openMenu]);

  // Clicking outside the bar ends keyboard mode without stealing focus from the clicked target.
  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (activeRef.current && !barRef.current?.contains(event.target as Node)) leaveBar(false);
    };
    window.addEventListener("mousedown", onMouseDown);
    return () => window.removeEventListener("mousedown", onMouseDown);
  }, [leaveBar]);

  const openAt = (index: number, focus: FocusTarget) => {
    setOpenMenu(index);
    setOpenFocus(focus);
    setFocusedTop(index);
    if (!focus) return;
    activeRef.current = true;
  };

  const moveMenu = (from: number, dir: 1 | -1, keepOpen: boolean) => {
    const next = (from + dir + menus.length) % menus.length;
    if (keepOpen) openAt(next, "first");
    else focusTop(next);
  };

  const onTopKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const handled = (open?: FocusTarget) => {
      event.preventDefault();
      event.stopPropagation();
      if (open) openAt(index, open);
    };
    switch (event.key) {
      case "ArrowRight":
        handled();
        moveMenu(index, 1, openMenu !== null);
        break;
      case "ArrowLeft":
        handled();
        moveMenu(index, -1, openMenu !== null);
        break;
      case "ArrowDown":
      case "Enter":
      case " ":
        handled("first");
        break;
      case "ArrowUp":
        handled("last");
        break;
      case "Escape":
        handled();
        leaveBar(true);
        break;
    }
  };

  return (
    <div
      ref={barRef}
      className="menu-bar"
      role="menubar"
      onClick={(event) => event.stopPropagation()}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (next && !event.currentTarget.contains(next)) leaveBar(false);
      }}
    >
      {menus.map((menu, index) => (
        <div key={menu.label} className="menu-bar-item">
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={openMenu === index}
            tabIndex={focusedTop === index ? 0 : -1}
            className={`menu-bar-label${openMenu === index ? " open" : ""}`}
            onFocus={() => setFocusedTop(index)}
            onKeyDown={(event) => onTopKeyDown(event, index)}
            onClick={() => {
              setOpenFocus(null);
              setOpenMenu((current) => (current === index ? null : index));
            }}
            onMouseEnter={() => {
              if (openMenu === null) return;
              setOpenFocus(null);
              setOpenMenu(index);
            }}
          >
            {menu.label}
          </button>
          {openMenu === index && (
            <MenuList
              items={menu.items}
              label={menu.label}
              initialFocus={openFocus}
              onDone={() => leaveBar(true)}
              onLeft={() => moveMenu(index, -1, true)}
              onRight={() => moveMenu(index, 1, true)}
              onEscape={() => {
                setOpenMenu(null);
                setOpenFocus(null);
                focusTop(index);
              }}
            />
          )}
        </div>
      ))}
    </div>
  );
}

interface MenuListProps {
  items: MenuItem[];
  label: string;
  initialFocus: FocusTarget;
  submenu?: boolean;
  onDone: () => void;
  onLeft: () => void;
  onRight: () => void;
  onEscape: () => void;
}

function MenuList({ items, label, initialFocus, submenu, onDone, onLeft, onRight, onEscape }: MenuListProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const [focusedIndex, setFocusedIndex] = useState(() =>
    initialFocus === "last" ? lastEnabled(items) : initialFocus === "first" ? firstEnabled(items) : -1,
  );

  const rows = () => Array.from(listRef.current?.children ?? []) as HTMLElement[];
  const focusRow = (index: number) => {
    if (index < 0) return;
    setFocusedIndex(index);
    rows()[index]?.focus();
  };

  useEffect(() => {
    if (initialFocus) focusRow(focusedIndex);
    // Only on mount: the list is remounted for each opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const current = rows().indexOf(event.target as HTMLElement);
    const handled = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    switch (event.key) {
      case "ArrowDown":
        handled();
        focusRow(nextEnabledIndex(items, current, 1));
        return;
      case "ArrowUp":
        handled();
        focusRow(nextEnabledIndex(items, current, -1));
        return;
      case "Home":
        handled();
        focusRow(firstEnabled(items));
        return;
      case "End":
        handled();
        focusRow(lastEnabled(items));
        return;
      case "ArrowLeft":
        handled();
        onLeft();
        return;
      case "ArrowRight":
        handled();
        onRight();
        return;
      case "Escape":
        handled();
        onEscape();
        return;
    }
    if (event.key.length === 1 && event.key !== " ") {
      handled();
      focusRow(findByFirstLetter(items, event.key, current));
    }
  };

  return (
    <ul
      ref={listRef}
      role="menu"
      aria-label={label}
      className={`menu-dropdown${submenu ? " menu-submenu" : ""}`}
      onKeyDown={onKeyDown}
    >
      {items.map((item, index) => (
        <MenuItemRow
          key={item.separator ? `sep-${index}` : item.label}
          item={item}
          tabbable={focusedIndex === index}
          onFocusRow={() => setFocusedIndex(index)}
          onDone={onDone}
          onRight={onRight}
        />
      ))}
    </ul>
  );
}

interface MenuItemRowProps {
  item: MenuItem;
  tabbable: boolean;
  onFocusRow: () => void;
  onDone: () => void;
  onRight: () => void;
}

function MenuItemRow({ item, tabbable, onFocusRow, onDone, onRight }: MenuItemRowProps) {
  const [submenuOpen, setSubmenuOpen] = useState(false);
  const [submenuFocus, setSubmenuFocus] = useState<FocusTarget>(null);
  const rowRef = useRef<HTMLLIElement>(null);

  if (item.separator) return <li className="menu-separator" role="separator" />;

  const activate = () => {
    if (item.disabled || item.submenu) return;
    item.onSelect?.();
    onDone();
  };

  const closeSubmenu = () => {
    setSubmenuOpen(false);
    setSubmenuFocus(null);
    rowRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLLIElement>) => {
    // Nested submenu rows bubble through here; only act on our own focus.
    if (event.target !== event.currentTarget || event.ctrlKey || event.altKey || event.metaKey) return;
    const isActivate = event.key === "Enter" || event.key === " ";
    const opensSubmenu = item.submenu && !item.disabled && (isActivate || event.key === "ArrowRight");
    if (opensSubmenu) {
      event.preventDefault();
      event.stopPropagation();
      setSubmenuFocus("first");
      setSubmenuOpen(true);
    } else if (isActivate) {
      event.preventDefault();
      event.stopPropagation();
      activate();
    }
  };

  const role = item.checked !== undefined ? "menuitemcheckbox" : "menuitem";

  return (
    <li
      ref={rowRef}
      role={role}
      tabIndex={tabbable ? 0 : -1}
      aria-checked={item.checked !== undefined ? item.checked : undefined}
      aria-disabled={item.disabled || undefined}
      aria-haspopup={item.submenu ? "menu" : undefined}
      aria-expanded={item.submenu ? submenuOpen : undefined}
      className={`menu-item${item.disabled ? " disabled" : ""}`}
      onFocus={(event) => event.target === event.currentTarget && onFocusRow()}
      onKeyDown={onKeyDown}
      onMouseEnter={() => item.submenu && setSubmenuOpen(true)}
      onMouseLeave={() => {
        if (!item.submenu) return;
        setSubmenuOpen(false);
        setSubmenuFocus(null);
      }}
      onClick={activate}
    >
      <span className="menu-item-check">{item.checked ? <Icon icon={Check} size={14} /> : null}</span>
      <span className="menu-item-label">{item.label}</span>
      {item.shortcut && <span className="menu-item-shortcut">{item.shortcut}</span>}
      {item.submenu && <span className="menu-item-arrow">
          <Icon icon={ChevronRight} size={14} />
        </span>}
      {item.submenu && submenuOpen && (
        <MenuList
          items={item.submenu}
          label={item.label}
          initialFocus={submenuFocus}
          submenu
          onDone={onDone}
          onLeft={closeSubmenu}
          onRight={onRight}
          onEscape={closeSubmenu}
        />
      )}
    </li>
  );
}

export default MenuBar;
