import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { Icon } from "./Icon";
import { cursorStore } from "../utils/cursorStore";
import { parseUdlClass, type UdlMember, type UdlMemberKind } from "../utils/udlClass";

interface ClassInspectorProps {
  /** Current text of the active .cls tab. */
  content: string;
  onReveal: (line: number) => void;
  onClose: () => void;
}

const GROUPS: { title: string; kinds: UdlMemberKind[] }[] = [
  { title: "Parâmetros", kinds: ["Parameter"] },
  { title: "Propriedades", kinds: ["Property", "Relationship"] },
  { title: "Métodos", kinds: ["Method", "ClassMethod", "ClientMethod"] },
  { title: "Índices", kinds: ["Index", "ForeignKey"] },
  { title: "Queries e Triggers", kinds: ["Query", "Trigger"] },
  { title: "XData, Storage e Projeções", kinds: ["XData", "Storage", "Projection"] },
];

function kindBadge(kind: UdlMemberKind): string | null {
  if (kind === "ClassMethod") return "class";
  if (kind === "ClientMethod") return "client";
  if (kind === "Relationship") return "rel";
  if (kind === "ForeignKey") return "fk";
  if (kind === "Trigger" || kind === "Query" || kind === "XData" || kind === "Storage" || kind === "Projection")
    return kind.toLowerCase();
  return null;
}

function typeLabel(member: UdlMember): string {
  if (member.kind === "Index") return member.on ? `On ${member.on}` : "";
  if (member.kind === "ForeignKey") return member.references ? `→ ${member.references}` : "";
  if (member.kind === "Parameter") {
    const parts = [member.type, member.value !== undefined ? `= ${member.value}` : undefined];
    return parts.filter(Boolean).join(" ");
  }
  const base = member.type ?? "";
  return member.typeParams ? `${base}(${member.typeParams})` : base;
}

function KeywordChips({ keywords }: { keywords: { name: string; value?: string }[] }) {
  if (keywords.length === 0) return null;
  return (
    <span className="class-inspector-chips">
      {keywords.map((keyword, index) => (
        <span key={`${keyword.name}:${index}`} className="class-inspector-chip">
          {keyword.value !== undefined ? `${keyword.name} = ${keyword.value}` : keyword.name}
        </span>
      ))}
    </span>
  );
}

export default function ClassInspector({ content, onReveal, onClose }: ClassInspectorProps) {
  const [debounced, setDebounced] = useState(content);
  const [filter, setFilter] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const cursor = useSyncExternalStore(cursorStore.subscribe, cursorStore.get);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(content), 300);
    return () => window.clearTimeout(timer);
  }, [content]);

  const info = useMemo(() => parseUdlClass(debounced), [debounced]);
  const needle = filter.trim().toLowerCase();

  const groups = useMemo(
    () =>
      GROUPS.map((group) => ({
        ...group,
        members: info.members.filter(
          (member) =>
            group.kinds.includes(member.kind) &&
            (!needle ||
              member.name.toLowerCase().includes(needle) ||
              (member.type ?? "").toLowerCase().includes(needle) ||
              member.keywords.some((keyword) => keyword.name.toLowerCase().includes(needle))),
        ),
      })).filter((group) => group.members.length > 0),
    [info, needle],
  );

  const cursorLine = cursor?.line ?? null;
  const activeMember =
    cursorLine === null
      ? null
      : (info.members.find((m) => cursorLine >= m.startLine && cursorLine <= m.endLine) ?? null);

  const toggle = (title: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });

  return (
    <aside className="class-inspector" aria-label="Inspetor de classe">
      <div className="class-inspector-head">
        <span>Inspetor de classe</span>
        <button
          type="button"
          className="class-inspector-close"
          onClick={onClose}
          title="Fechar"
          aria-label="Fechar inspetor"
        >
          <Icon icon={X} size={14} />
        </button>
      </div>
      {info.name && (
        <div className="class-inspector-class">
          <button
            type="button"
            className="class-inspector-classname"
            onClick={() => onReveal(info.startLine)}
            title={info.name}
          >
            {info.name}
          </button>
          {info.extends.length > 0 && (
            <div className="class-inspector-extends">Extends {info.extends.join(", ")}</div>
          )}
          <KeywordChips keywords={info.keywords} />
        </div>
      )}
      <input
        className="class-inspector-filter"
        type="search"
        placeholder="Filtrar membros..."
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        aria-label="Filtrar membros"
      />
      <div className="class-inspector-body">
        {!info.name && (
          <div className="class-inspector-empty">Nenhuma classe reconhecida neste documento.</div>
        )}
        {info.name && groups.length === 0 && (
          <div className="class-inspector-empty">Nenhum membro encontrado.</div>
        )}
        {groups.map((group) => {
          const isCollapsed = collapsed.has(group.title) && !needle;
          return (
            <section key={group.title} className="class-inspector-group">
              <button
                type="button"
                className="class-inspector-group-title"
                onClick={() => toggle(group.title)}
                aria-expanded={!isCollapsed}
              >
                <Icon icon={isCollapsed ? ChevronRight : ChevronDown} size={14} />
                {group.title}
                <span className="class-inspector-count">{group.members.length}</span>
              </button>
              {!isCollapsed &&
                group.members.map((member) => {
                  const badge = kindBadge(member.kind);
                  const label = typeLabel(member);
                  return (
                    <button
                      type="button"
                      key={`${member.kind}:${member.startLine}`}
                      className={`class-inspector-row${member === activeMember ? " active" : ""}`}
                      onClick={() => onReveal(member.startLine)}
                      title={member.headerText}
                    >
                      <span className="class-inspector-row-main">
                        <span className="class-inspector-name">{member.name}</span>
                        {badge && <span className="class-inspector-kind">{badge}</span>}
                        {label && <span className="class-inspector-type">{label}</span>}
                      </span>
                      <KeywordChips keywords={member.keywords} />
                    </button>
                  );
                })}
            </section>
          );
        })}
      </div>
    </aside>
  );
}
