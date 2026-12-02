import { BookOpen, Files, ListTree, Search, Server } from "lucide-react";
import { Icon, type IconComponent } from "./Icon";
import type { ActivityView } from "../utils/activityView";

interface ActivityItem {
  view: ActivityView;
  label: string;
  shortcut?: string;
  icon: IconComponent;
}

const ITEMS: ActivityItem[] = [
  { view: "explorer", label: "Explorador", shortcut: "Ctrl+Shift+E", icon: Files },
  { view: "search", label: "Busca", shortcut: "Ctrl+Shift+F", icon: Search },
  { view: "servers", label: "Servidores", icon: Server },
  { view: "specs", label: "Specs", icon: BookOpen },
  { view: "inspector", label: "Inspector (Studio)", icon: ListTree },
];

interface ActivityBarProps {
  activeView: ActivityView;
  /** Whether the sidebar is open; the active button is only "pressed" while it is. */
  sidebarOpen: boolean;
  onSelect: (view: ActivityView) => void;
}

/** Vertical icon column left of the sidebar, always visible. Toolbar semantics with toggle buttons
 * (aria-pressed): a click toggles/switches the sidebar view (rule in utils/activityView.ts). */
function ActivityBar({ activeView, sidebarOpen, onSelect }: ActivityBarProps) {
  return (
    <div className="activity-bar" role="toolbar" aria-label="Barra de atividades" aria-orientation="vertical">
      {ITEMS.map((item) => {
        const pressed = sidebarOpen && item.view === activeView;
        const title = item.shortcut ? `${item.label} (${item.shortcut})` : item.label;
        return (
          <button
            key={item.view}
            type="button"
            className={`activity-bar-item${pressed ? " active" : ""}`}
            title={title}
            aria-label={item.label}
            aria-pressed={pressed}
            onClick={() => onSelect(item.view)}
          >
            <Icon icon={item.icon} size={22} />
          </button>
        );
      })}
    </div>
  );
}

export default ActivityBar;
