import { useMemo, useState } from "react";
import { parseUdlClass, type UdlMember } from "../utils/udlClass";
import { computeClassHeaderEdit, computeMemberEdit } from "../utils/udlEdit";
import { CATEGORIES, applyKeywordEdit, categoryForKind, type KeywordCategory } from "../utils/classKeywords";
import {
  DATA_NODES_ROW,
  inspectorRows,
  memberKey,
  memberSummary,
  modifiedRowNames,
  type InspectorRow,
} from "../utils/inspectorModel";
import {
  computeInsertStorage,
  computeStorageEdit,
  parseStorageMember,
  type NewStorageOptions,
  type StorageModel,
} from "../utils/udlStorage";
import StorageDataNodesDialog from "./StorageDataNodesDialog";
import SqlStorageMapDialog from "./SqlStorageMapDialog";
import NewStorageWizard from "./NewStorageWizard";

interface StudioInspectorProps {
  /** Current text of the .cls tab (re-parsed on every render). */
  content: string;
  /** Text as last saved/loaded: values that differ from it are shown as modified. */
  savedContent: string;
  /** Replaces lines startLine..endLine of the buffer; false when it could not be applied. */
  onReplaceLines: (startLine: number, endLine: number, text: string) => boolean;
  /** When set the document is read-only: editing is disabled and this is the reason. */
  readOnlyReason?: string;
}

type Dialog = "dataNodes" | "sqlMap" | "newStorage" | null;

/** Text input that commits on Enter/blur and reverts on Esc. */
function CommitInput({
  value,
  disabled,
  onCommit,
  onFocus,
}: {
  value: string;
  disabled?: boolean;
  onCommit: (next: string) => void;
  onFocus?: () => void;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <input
      className="ui-input studio-inspector-input"
      value={draft}
      disabled={disabled}
      onChange={(event) => setDraft(event.target.value)}
      onFocus={onFocus}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          setDraft(value);
          const el = event.currentTarget;
          requestAnimationFrame(() => el.blur());
        }
      }}
    />
  );
}

function RowEditor({
  row,
  disabled,
  onChange,
  onFocus,
}: {
  row: InspectorRow;
  disabled: boolean;
  onChange: (value: string) => void;
  onFocus: () => void;
}) {
  if (row.type === "boolean") {
    return (
      <select
        className="ui-select studio-inspector-input"
        value={row.value === "True" ? "True" : "False"}
        disabled={disabled}
        onFocus={onFocus}
        onChange={(event) => onChange(event.target.value)}
      >
        <option>True</option>
        <option>False</option>
      </select>
    );
  }
  if (row.type === "enum" && row.values) {
    const options = row.values.includes(row.value) || row.value === "" ? row.values : [row.value, ...row.values];
    return (
      <select
        className="ui-select studio-inspector-input"
        value={row.value}
        disabled={disabled}
        onFocus={onFocus}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value=""></option>
        {options.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
    );
  }
  return <CommitInput value={row.value} disabled={disabled} onFocus={onFocus} onCommit={onChange} />;
}

/** Studio-style Class Inspector docked in the sidebar, bound to one .cls document. */
function StudioInspector({ content, savedContent, onReplaceLines, readOnlyReason }: StudioInspectorProps) {
  const info = useMemo(() => parseUdlClass(content), [content]);
  const [category, setCategory] = useState<KeywordCategory>("Class");
  // Item per category; "" is the "(Resumo)" entry. Undefined = use the default.
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [focusedName, setFocusedName] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [error, setError] = useState<string | null>(null);

  const disabled = readOnlyReason !== undefined;
  const members = useMemo(() => info.members.filter((m) => categoryForKind(m.kind) === category), [info, category]);
  const chosen = selected[category] ?? (members.length === 1 ? memberKey(members[0]) : "");
  const member: UdlMember | undefined = category === "Class" ? undefined : members.find((m) => memberKey(m) === chosen);
  const showSummary = category !== "Class" && !member && members.length > 0;

  const rows = useMemo(
    () => (category === "Class" || member ? inspectorRows(content, info, category, member) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [category, content, member?.name, member?.startLine],
  );
  const modified = useMemo(
    () => (category === "Class" || member ? modifiedRowNames(content, savedContent, category, member ? memberKey(member) : null) : new Set<string>()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [category, content, savedContent, member?.name, member?.startLine],
  );
  const focused = rows.find((r) => r.name === focusedName) ?? null;
  const storage = category === "Storage" && member ? parseStorageMember(content, member) : null;
  const propertyNames = useMemo(
    () => info.members.filter((m) => m.kind === "Property" || m.kind === "Relationship").map((m) => m.name),
    [info],
  );

  function apply(edit: { startLine: number; endLine: number; text: string } | null): boolean {
    if (!edit || !onReplaceLines(edit.startLine, edit.endLine, edit.text)) {
      setError("Não foi possível aplicar a alteração: o texto da classe mudou. Tente novamente.");
      return false;
    }
    setError(null);
    return true;
  }

  function updateStorage(model: StorageModel) {
    if (disabled || !member) return;
    apply(computeStorageEdit(content, member, model));
  }

  function editKeyword(name: string, value: string) {
    if (disabled) return;
    if (category === "Storage") {
      if (!storage) return;
      const row = rows.find((r) => r.name === name);
      const text = row?.type === "boolean" ? (/^true$/i.test(value) ? "1" : "") : value.trim();
      updateStorage({ ...storage, fields: { ...storage.fields, [name]: text } });
      return;
    }
    const keywords = category === "Class" ? info.keywords : (member?.keywords ?? []);
    const next = applyKeywordEdit(category, keywords, name, value);
    if (category === "Class") apply(computeClassHeaderEdit(content, next));
    else if (member) apply(computeMemberEdit(content, member, { keywords: next }));
  }

  function openRowDialog(row: InspectorRow) {
    if (row.special === "dataNodes") setDialog("dataNodes");
    else if (row.special === "sqlMap") setDialog("sqlMap");
  }

  function createStorage(options: NewStorageOptions) {
    if (apply(computeInsertStorage(content, info.name ?? "", options))) {
      setSelected((prev) => ({ ...prev, Storage: `Storage:${options.name}` }));
      setDialog(null);
    }
  }

  const persistent = info.extends.some((e) => /persistent/i.test(e));
  const noStorage = category === "Storage" && members.length === 0;

  return (
    <div className="studio-inspector">
      <div className="ui-panel-header">
        <span>Inspector</span>
        <span className="studio-inspector-class" title={info.name ?? undefined}>
          {info.name ?? "(sem classe)"}
        </span>
      </div>
      <div className="studio-inspector-selectors">
        <select
          className="ui-select"
          value={category}
          aria-label="Tipo de membro"
          onChange={(event) => {
            setCategory(event.target.value as KeywordCategory);
            setFocusedName(null);
            setError(null);
          }}
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {category !== "Class" && (
          <select
            className="ui-select"
            value={member ? memberKey(member) : ""}
            aria-label="Item"
            disabled={members.length === 0}
            onChange={(event) => {
              setSelected((prev) => ({ ...prev, [category]: event.target.value }));
              setFocusedName(null);
            }}
          >
            <option value="">(Resumo)</option>
            {members.map((m) => (
              <option key={memberKey(m)} value={memberKey(m)}>
                {m.name}
              </option>
            ))}
          </select>
        )}
        {disabled && (
          <span className="ui-badge" title={readOnlyReason}>
            Somente leitura
          </span>
        )}
        {error && <span className="studio-inspector-error">{error}</span>}
      </div>

      <div className="studio-inspector-body">
        {noStorage ? (
          <div className="ui-empty">
            <div>{persistent ? "Classe sem Storage" : "Classe sem Storage (não persistente)"}</div>
            <button
              type="button"
              className="ui-btn studio-inspector-new"
              disabled={disabled || info.name === null}
              onClick={() => setDialog("newStorage")}
            >
              Novo Storage…
            </button>
          </div>
        ) : category !== "Class" && members.length === 0 ? (
          <div className="ui-empty">Esta classe não tem membros de {category}.</div>
        ) : showSummary ? (
          <table className="ui-table studio-inspector-grid">
            <thead>
              <tr>
                <th>Nome</th>
                <th>Tipo</th>
              </tr>
            </thead>
            <tbody>
              {memberSummary(info, category).map((item) => (
                <tr
                  key={item.key}
                  title="Clique duas vezes para selecionar"
                  onDoubleClick={() => setSelected((prev) => ({ ...prev, [category]: item.key }))}
                >
                  <td>{item.name}</td>
                  <td>{item.type}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="ui-table studio-inspector-grid">
            <thead>
              <tr>
                <th style={{ width: "42%" }}>Keyword</th>
                <th>Valor</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const isModified = modified.has(row.name);
                const cls = `${row.present ? "studio-inspector-set" : ""}${isModified ? " studio-inspector-modified" : ""}`.trim();
                return (
                  <tr
                    key={row.name}
                    className={focusedName === row.name ? "studio-inspector-row-focused" : undefined}
                    onClick={() => setFocusedName(row.name)}
                    onDoubleClick={() => row.special && openRowDialog(row)}
                  >
                    <td className={cls || undefined}>
                      {row.name}
                      {!row.known && <span className="studio-inspector-unknown"> *</span>}
                    </td>
                    <td className={cls || undefined}>
                      {row.special ? (
                        <div className="studio-inspector-cell">
                          <span className="studio-inspector-summary">{row.value}</span>
                          <button
                            type="button"
                            className="ui-btn studio-inspector-edit"
                            title={row.name === DATA_NODES_ROW ? "Editar Data Nodes" : "Editar SQL Storage Map"}
                            aria-label={`Editar ${row.name}`}
                            onClick={() => openRowDialog(row)}
                          >
                            …
                          </button>
                        </div>
                      ) : (
                        <RowEditor
                          key={`${row.name}=${row.value}`}
                          row={row}
                          disabled={disabled}
                          onFocus={() => setFocusedName(row.name)}
                          onChange={(value) => editKeyword(row.name, value)}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="studio-inspector-desc">
        {focused ? (
          <>
            <strong>{focused.name}</strong>
            {" — "}
            {focused.description}
            {focused.default ? ` Padrão: ${focused.default}.` : ""}
          </>
        ) : (
          "Selecione uma keyword para ver a descrição."
        )}
      </div>

      {dialog === "dataNodes" && storage && (
        <StorageDataNodesDialog
          model={storage}
          propertyNames={propertyNames}
          readOnly={disabled}
          onCancel={() => setDialog(null)}
          onOk={(next) => {
            setDialog(null);
            updateStorage(next);
          }}
        />
      )}
      {dialog === "sqlMap" && storage && (
        <SqlStorageMapDialog
          model={storage}
          readOnly={disabled}
          onCancel={() => setDialog(null)}
          onOk={(next) => {
            setDialog(null);
            updateStorage(next);
          }}
        />
      )}
      {dialog === "newStorage" && (
        <NewStorageWizard
          className={info.name ?? ""}
          existingNames={members.map((m) => m.name)}
          onCancel={() => setDialog(null)}
          onFinish={createStorage}
        />
      )}
    </div>
  );
}

export default StudioInspector;
