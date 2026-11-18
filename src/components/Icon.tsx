import type { ComponentType } from "react";
import {
  ArrowLeftRight,
  Braces,
  ClipboardList,
  Code,
  Cog,
  Cpu,
  Database,
  File,
  FileCode,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  Globe,
  Hash,
  Image,
  LayoutDashboard,
  MessageSquare,
  Package,
  Palette,
  Pencil,
  Puzzle,
  ScrollText,
  Search,
  Table,
  Terminal,
  Workflow,
  Wrench,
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

/** Document kind derived from the extension — drives both the icon and its color
 * (`.file-tree-icon[data-kind="…"]` in style.css). */
export type FileKind =
  | "class" | "routine" | "intermediate" | "include" | "basic" | "web" | "script" | "style"
  | "xml" | "bpl" | "dtl" | "dfi" | "message" | "lookup" | "json" | "markdown" | "text"
  | "image" | "global" | "package" | "file";

const KIND_BY_EXT: Record<string, FileKind> = {
  cls: "class",
  mac: "routine",
  int: "intermediate",
  inc: "include",
  bas: "basic", mvb: "basic", mvi: "basic",
  csp: "web", csr: "web", html: "web", htm: "web",
  js: "script", ts: "script",
  css: "style",
  xml: "xml",
  bpl: "bpl",
  dtl: "dtl",
  dfi: "dfi",
  hl7: "message", x12: "message",
  lut: "lookup",
  json: "json",
  md: "markdown",
  txt: "text", log: "text",
  png: "image", jpg: "image", jpeg: "image", gif: "image", svg: "image", ico: "image",
  gbl: "global",
  pkg: "package",
};

const KIND_ICONS: Record<FileKind, IconComponent> = {
  class: Braces,
  routine: Cog,
  intermediate: Cpu,
  include: Hash,
  basic: ScrollText,
  web: Globe,
  script: FileCode,
  style: Palette,
  xml: Code,
  bpl: Workflow,
  dtl: ArrowLeftRight,
  dfi: LayoutDashboard,
  message: MessageSquare,
  lookup: Table,
  json: FileJson,
  markdown: FileText,
  text: FileText,
  image: Image,
  global: Database,
  package: Package,
  file: File,
};

/** Kind of a document by its extension (default: generic "file"). */
export function fileKindFor(name: string): FileKind {
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  return KIND_BY_EXT[ext] ?? "file";
}

/** Icon component for a document by its extension (default: generic file). */
export function fileIconFor(name: string): IconComponent {
  return KIND_ICONS[fileKindFor(name)];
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
