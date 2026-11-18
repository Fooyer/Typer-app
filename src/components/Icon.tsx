import type { ComponentType } from "react";
import {
  Braces,
  ClipboardList,
  File,
  Pencil,
  Search,
  Terminal,
  Puzzle,
  Wrench,
  FileCog,
  FileJson,
  FileSymlink,
  FileText,
  Folder,
  FolderOpen,
  Globe,
  ScrollText,
  type LucideProps,
} from "lucide-react";

export type IconComponent = ComponentType<LucideProps>;

export const ICON_SIZE = 16;
export const ICON_STROKE = 1.75;

interface IconProps extends Omit<LucideProps, "ref"> {
  /** The lucide icon component to render. */
  icon: IconComponent;
}

/** Thin wrapper over lucide icons: consistent size/stroke, inherits the text color (currentColor)
 * and is hidden from assistive tech by default (the parent button carries the aria-label). */
export function Icon({
  icon: Glyph,
  size = ICON_SIZE,
  strokeWidth = ICON_STROKE,
  ...rest
}: IconProps) {
  return (
    <Glyph
      size={size}
      strokeWidth={strokeWidth}
      color="currentColor"
      aria-hidden={rest["aria-label"] ? undefined : true}
      focusable={false}
      {...rest}
    />
  );
}

const FILE_ICONS: Record<string, IconComponent> = {
  cls: Braces,
  mac: FileCog,
  int: FileCog,
  inc: FileSymlink,
  csp: Globe,
  csr: Globe,
  bas: ScrollText,
  md: FileText,
  json: FileJson,
};

/** Icon component for a document by its extension (default: generic file). */
export function fileIconFor(name: string): IconComponent {
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  return FILE_ICONS[ext] ?? File;
}

/** Icon component for a folder row. */
export function folderIconFor(open: boolean): IconComponent {
  return open ? FolderOpen : Folder;
}

const TOOL_ICONS: Record<string, IconComponent> = {
  read: Search,
  grep: Search,
  glob: Search,
  list: Search,
  edit: Pencil,
  write: Pencil,
  patch: Pencil,
  bash: Terminal,
  webfetch: Globe,
  todowrite: ClipboardList,
  todoread: ClipboardList,
  task: Puzzle,
};

/** Icon component for an agent tool call (default: wrench). */
export function toolIconFor(tool: string): IconComponent {
  return TOOL_ICONS[tool.toLowerCase()] ?? Wrench;
}
