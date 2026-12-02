import { useEffect, useRef } from "react";
import { findCommandForEvent, isShortcutClaimed, type Command } from "./registry";

/**
 * One capture-phase keydown listener, registered once. It reads the latest commands from a ref,
 * so closures never go stale. Capture phase keeps Monaco from swallowing Ctrl+W / Ctrl+Tab.
 */
export function useCommandDispatcher(commands: Command[]): void {
  const commandsRef = useRef(commands);
  commandsRef.current = commands;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const commands = commandsRef.current;
      if (!isShortcutClaimed(commands, event)) return;
      event.preventDefault();
      findCommandForEvent(commands, event)?.run();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
}
