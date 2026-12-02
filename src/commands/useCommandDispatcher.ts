import { useEffect, useRef } from "react";
import { findCommandForEvent, isShortcutClaimed, type Command } from "./registry";

/**
 * One capture-phase keydown listener, registered once. It reads the latest commands from a ref,
 * so closures never go stale. Capture phase on window runs before Monaco sees the key.
 */
export function useCommandDispatcher(commands: Command[]): void {
  const commandsRef = useRef(commands);
  commandsRef.current = commands;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const commands = commandsRef.current;
      if (!isShortcutClaimed(commands, event)) return;
      // stopPropagation too: Monaco handles keys on its own DOM node (bubbling), so without it F1
      // would also open Monaco's palette and Ctrl+W/Ctrl+Tab could reach the editor.
      event.preventDefault();
      event.stopPropagation();
      findCommandForEvent(commands, event)?.run();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
}
