import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronRight, ExternalLink, Pencil, X } from "lucide-react";
import { Icon } from "./Icon";
import { cursorStore } from "../utils/cursorStore";
import {
  parseKeywordList,
  parseUdlClass,
  type UdlKeyword,
  type UdlMember,
  type UdlMemberKind,
} from "../utils/udlClass";
import { hasKeyword, removeKeyword, setKeyword, toggleKeyword, type MemberChanges } from "../utils/udlEdit";

interface ClassInspectorProps {
  /** Current text of the active .cls tab. */
  content: string;
  onReveal: (line: number) => void;
  /** Rewrites the member's header in the buffer; false when the text no longer matches. */
  onApplyEdit?: (member: UdlMember, changes: MemberChanges) => boolean;
  /** When set the tab/root is read-only: editing is disabled and this is the tooltip. */
  readOnlyReason?: string;
  /** Opens the Studio-style Inspector tab for this class. */
  onOpenStudio?: () => void;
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

const METHOD_KEYWORDS = ["Private", "Final", "SqlProc", "Internal"];
const COMMON_KEYWORDS: Partial<Record<UdlMemberKind, string[]>> = {
  Property: ["Required", "Transient", "Calculated", "Private", "ReadOnly", "Final", "Internal"],
  Relationship: ["Required", "Transient", "Private", "ReadOnly", "Final", "Internal"],
  Parameter: ["Final", "Internal"],
  Method: METHOD_KEYWORDS,
  ClassMethod: METHOD_KEYWORDS,
  ClientMethod: METHOD_KEYWORDS,
  Index: ["Unique", "IdKey", "PrimaryKey"],
};
const HAS_TYPE_SLOT = new Set<UdlMemberKind>([
  "Parameter",
  "Property",
  "Relationship",
  "Method",
  "ClassMethod",
  "ClientMethod",
  "Query",
  "Projection",
]);

function MemberEditor({
  member,
  onApply,
  onCancel,
}: {
  member: UdlMember;
  onApply: (changes: MemberChanges) => boolean;
  onCancel: () => void;
}) {
  const [type, setType] = useState(member.type ?? "");
  const [value, setValue] = useState(member.value ?? "");
  const [keywords, setKeywords] = useState<UdlKeyword[]>(member.keywords);
  const [adding, setAdding] = useState("");
  const [error, setError] = useState("");
  const hasType = HAS_TYPE_SLOT.has(member.kind);
  const isParameter = member.kind === "Parameter";
  const common = COMMON_KEYWORDS[member.kind] ?? [];

  const commit = () => {
    let finalKeywords = keywords;
    const pending = adding.trim();
    if (pending) {
      for (const kw of parseKeywordList(pending)) finalKeywords = setKeyword(finalKeywords, kw.name, kw.value);
    }
    const changes: MemberChanges = { keywords: finalKeywords };
    if (hasType && type.trim() !== (member.type ?? "")) changes.type = type.trim();
    if (isParameter && value.trim() !== (member.value ?? "")) changes.value = value.trim() || undefined;
    if (!onApply(changes)) setError("O texto mudou; feche e reabra o editor.");
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    } else if (event.key === "Enter" && (event.target as HTMLElement).tagName === "INPUT") {
      event.preventDefault();
      commit();
    }
  };

  return (
    <div className="class-inspector-editor" onKeyDown={onKeyDown}>
      {hasType && (
        <label className="class-inspector-field">
          <span>Tipo</span>
          <input value={type} onChange={(e) => setType(e.target.value)} autoFocus spellCheck={false} />
        </label>
      )}
      {isParameter && (
        <label className="class-inspector-field">
          <span>Valor</span>
          <input value={value} onChange={(e) => setValue(e.target.value)} spellCheck={false} />
        </label>
      )}
      {common.length > 0 && (
        <div className="class-inspector-toggles">
          {common.map((name) => (
            <label key={name} className="class-inspector-toggle">
              <input
                type="checkbox"
                checked={hasKeyword(keywords, name)}
                onChange={() => setKeywords((prev) => toggleKeyword(prev, name))}
              />
              {name}
            </label>
          ))}
        </div>
      )}
      {keywords.length > 0 && (
        <div className="class-inspector-chips">
          {keywords.map((keyword) => (
            <span key={keyword.name} className="class-inspector-chip editable">
              {keyword.value !== undefined ? `${keyword.name} = ${keyword.value}` : keyword.name}
              <button
                type="button"
                onClick={() => setKeywords((prev) => removeKeyword(prev, keyword.name))}
                title={`Remover ${keyword.name}`}
                aria-label={`Remover ${keyword.name}`}
              >
                <Icon icon={X} size={10} />
              </button>
            </span>
          ))}
        </div>
      )}
      <label className="class-inspector-field">
        <span>Keyword</span>
        <input
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          placeholder="Nome ou Nome = valor"
          spellCheck={false}
        />
      </label>
      {error && <div className="class-inspector-error">{error}</div>}
      <div className="class-inspector-actions">
        <button type="button" onClick={commit}>
          Aplicar
        </button>
        <button type="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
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

export default function ClassInspector({
  content,
  onReveal,
  onApplyEdit,
  readOnlyReason,
  onOpenStudio,
  onClose,
}: ClassInspectorProps) {
  const [editing, setEditing] = useState<string | null>(null);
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
        {onOpenStudio && (
          <button
            type="button"
            className="class-inspector-close"
            onClick={onOpenStudio}
            title="Abrir Inspector (Studio) em uma aba"
            aria-label="Abrir Inspector (Studio)"
          >
            <Icon icon={ExternalLink} size={14} />
          </button>
        )}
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
                  const key = `${member.kind}:${member.startLine}`;
                  return (
                    <div key={key} className="class-inspector-item">
                      <button
                        type="button"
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
                      {onApplyEdit && (
                        <button
                          type="button"
                          className="class-inspector-edit"
                          disabled={!!readOnlyReason}
                          onClick={() => setEditing(editing === key ? null : key)}
                          title={readOnlyReason ? `Somente leitura: ${readOnlyReason}` : "Editar"}
                          aria-label={`Editar ${member.name}`}
                        >
                          <Icon icon={Pencil} size={12} />
                        </button>
                      )}
                      {editing === key && onApplyEdit && !readOnlyReason && (
                        <MemberEditor
                          member={member}
                          onApply={(changes) => {
                            const ok = onApplyEdit(member, changes);
                            if (ok) setEditing(null);
                            return ok;
                          }}
                          onCancel={() => setEditing(null)}
                        />
                      )}
                    </div>
                  );
                })}
            </section>
          );
        })}
      </div>
    </aside>
  );
}
