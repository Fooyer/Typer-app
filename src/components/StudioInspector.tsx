import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { Icon } from "./Icon";
import { parseUdlClass, type UdlKeyword, type UdlMember } from "../utils/udlClass";
import { computeClassHeaderEdit, computeMemberEdit } from "../utils/udlEdit";
import {
  CATEGORIES,
  applyKeywordEdit,
  categoryForKind,
  keywordRows,
  type KeywordCategory,
  type KeywordRow,
} from "../utils/classKeywords";
import { computeStorageEdit, parseStorageMember, type StorageData, type StorageModel } from "../utils/udlStorage";

interface StudioInspectorProps {
  /** Current text of the source .cls tab (re-parsed on every render). */
  content: string;
  /** Replaces lines startLine..endLine of the source buffer; false when it could not be applied. */
  onReplaceLines: (startLine: number, endLine: number, text: string) => boolean;
  /** When set the source document is read-only: editing is disabled and this is the reason. */
  readOnlyReason?: string;
}

const STRUCTURES = ["listnode", "subnode", "node", "vector", "empty"];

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
          // Revert first, then leave the field without committing.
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
  row: KeywordRow;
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

const byName = (a: KeywordRow, b: KeywordRow) => a.name.toLowerCase().localeCompare(b.name.toLowerCase());

function StudioInspector({ content, onReplaceLines, readOnlyReason }: StudioInspectorProps) {
  const info = useMemo(() => parseUdlClass(content), [content]);
  const [category, setCategory] = useState<KeywordCategory>("Class");
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [focusedName, setFocusedName] = useState<string | null>(null);
  const [openData, setOpenData] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const disabled = readOnlyReason !== undefined;
  const members = useMemo(() => info.members.filter((m) => categoryForKind(m.kind) === category), [info, category]);
  const member: UdlMember | undefined =
    category === "Class" ? undefined : (members.find((m) => `${m.kind}:${m.name}` === selected[category]) ?? members[0]);

  const keywords: UdlKeyword[] = category === "Class" ? info.keywords : (member?.keywords ?? []);
  const storage = category === "Storage" && member ? parseStorageMember(content, member) : null;

  const rows = useMemo(() => {
    if (category === "Storage") {
      if (!storage) return [];
      // Storage keywords live in the XML body: expose the simple fields as a keyword list.
      const kws: UdlKeyword[] = Object.entries(storage.fields)
        .filter(([, v]) => v !== "")
        .map(([name, value]) => ({ name, value }));
      return keywordRows("Storage", kws).sort(byName);
    }
    return keywordRows(category, keywords).sort(byName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, content, member?.name, member?.startLine]);
  const focused = rows.find((r) => r.name === focusedName) ?? null;

  function apply(edit: { startLine: number; endLine: number; text: string } | null) {
    if (!edit || !onReplaceLines(edit.startLine, edit.endLine, edit.text)) {
      setError("Não foi possível aplicar a alteração: o texto da classe mudou. Tente novamente.");
      return;
    }
    setError(null);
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
    const next = applyKeywordEdit(category, keywords, name, value);
    if (category === "Class") apply(computeClassHeaderEdit(content, next));
    else if (member) apply(computeMemberEdit(content, member, { keywords: next }));
  }

  function patchData(index: number, patch: Partial<StorageData>) {
    if (!storage) return;
    const data = storage.data.map((d, i) => {
      if (i !== index) return d;
      const next: StorageData = { ...d, ...patch };
      for (const key of ["attribute", "structure", "subscript"] as const) if (!next[key]) delete next[key];
      return next;
    });
    updateStorage({ ...storage, data });
  }

  function renumber(values: StorageData["values"]): StorageData["values"] {
    return values.every((v) => /^\d+$/.test(v.name)) ? values.map((v, i) => ({ ...v, name: String(i + 1) })) : values;
  }

  function addDataNode() {
    if (!storage) return;
    let n = storage.data.length + 1;
    while (storage.data.some((d) => d.name === `Data${n}`)) n++;
    const name = `Data${n}`;
    updateStorage({ ...storage, data: [...storage.data, { name, structure: "listnode", values: [] }] });
    setOpenData((prev) => new Set(prev).add(name));
  }

  function toggleData(name: string) {
    setOpenData((prev) => {
      const next = new Set(prev);
      if (!next.delete(name)) next.add(name);
      return next;
    });
  }

  function swapValues(d: StorageData, i: number, a: number, b: number) {
    const values = d.values.map((x) => ({ ...x }));
    [values[a].value, values[b].value] = [values[b].value, values[a].value];
    patchData(i, { values });
  }

  const persistent = info.extends.some((e) => /persistent/i.test(e));

  return (
    <div className="studio-inspector">
      <div className="studio-inspector-title">
        <strong>{info.name ?? "(sem classe)"}</strong>
        {info.extends.length > 0 && <span className="studio-inspector-extends">Extends {info.extends.join(", ")}</span>}
        {category === "Storage" && members.length === 0 && (
          <span className="ui-badge">{persistent ? "Classe sem Storage" : "Classe sem Storage (não persistente)"}</span>
        )}
      </div>
      <div className="ui-toolbar">
        <select
          className="ui-select"
          value={category}
          aria-label="Categoria"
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
            value={member ? `${member.kind}:${member.name}` : ""}
            aria-label="Membro"
            disabled={members.length === 0}
            onChange={(event) => {
              setSelected((prev) => ({ ...prev, [category]: event.target.value }));
              setFocusedName(null);
            }}
          >
            {members.length === 0 && <option value="">(nenhum)</option>}
            {members.map((m) => (
              <option key={`${m.kind}:${m.name}`} value={`${m.kind}:${m.name}`}>
                {m.name}
              </option>
            ))}
          </select>
        )}
        {category !== "Class" && <span className="studio-inspector-count">{members.length} item(ns)</span>}
        {disabled && (
          <span className="ui-badge" title={readOnlyReason}>
            Somente leitura: {readOnlyReason}
          </span>
        )}
        {error && <span className="studio-inspector-error">{error}</span>}
      </div>

      <div className="studio-inspector-body">
        {category !== "Class" && !member ? (
          <div className="ui-empty">Esta classe não tem membros de {category}.</div>
        ) : (
          <table className="ui-table studio-inspector-grid">
            <thead>
              <tr>
                <th style={{ width: "34%" }}>Keyword</th>
                <th>Valor</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.name}
                  className={focusedName === row.name ? "studio-inspector-row-focused" : undefined}
                  onClick={() => setFocusedName(row.name)}
                >
                  <td className={row.present ? "studio-inspector-set" : undefined}>
                    {row.name}
                    {!row.known && <span className="studio-inspector-unknown"> *</span>}
                  </td>
                  <td className={row.present ? "studio-inspector-set" : undefined}>
                    <RowEditor
                      key={`${row.name}=${row.value}`}
                      row={row}
                      disabled={disabled}
                      onFocus={() => setFocusedName(row.name)}
                      onChange={(value) => editKeyword(row.name, value)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {category === "Storage" && storage && (
          <div className="studio-inspector-data">
            <div className="ui-panel-header">
              <span>Data</span>
              <button type="button" className="ui-btn" disabled={disabled} onClick={addDataNode}>
                <Icon icon={Plus} size={14} /> Adicionar nó Data
              </button>
            </div>
            {storage.data.length === 0 && <div className="ui-empty">Nenhum nó Data.</div>}
            {storage.data.map((d, i) => {
              const open = openData.has(d.name);
              return (
                <div className="studio-inspector-node" key={`${i}:${d.name}`}>
                  <div className="studio-inspector-node-head">
                    <button
                      type="button"
                      className="ui-btn-icon"
                      onClick={() => toggleData(d.name)}
                      aria-label={open ? "Recolher" : "Expandir"}
                    >
                      <Icon icon={open ? ChevronDown : ChevronRight} size={14} />
                    </button>
                    <span className="studio-inspector-node-name">{d.name}</span>
                    <span className="studio-inspector-count">{d.values.length} valor(es)</span>
                    <button
                      type="button"
                      className="ui-btn-icon"
                      disabled={disabled}
                      title="Remover nó Data"
                      aria-label="Remover nó Data"
                      onClick={() => updateStorage({ ...storage, data: storage.data.filter((_, k) => k !== i) })}
                    >
                      <Icon icon={Trash2} size={14} />
                    </button>
                  </div>
                  {open && (
                    <div className="studio-inspector-node-body">
                      <label>
                        Nome
                        <CommitInput
                          value={d.name}
                          disabled={disabled}
                          onCommit={(v) => v.trim() && patchData(i, { name: v.trim() })}
                        />
                      </label>
                      <label>
                        Attribute
                        <CommitInput
                          value={d.attribute ?? ""}
                          disabled={disabled}
                          onCommit={(v) => patchData(i, { attribute: v.trim() })}
                        />
                      </label>
                      <label>
                        Structure
                        <select
                          className="ui-select studio-inspector-input"
                          value={d.structure ?? ""}
                          disabled={disabled}
                          onChange={(event) => patchData(i, { structure: event.target.value })}
                        >
                          <option value=""></option>
                          {STRUCTURES.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                          {d.structure && !STRUCTURES.includes(d.structure) && <option>{d.structure}</option>}
                        </select>
                      </label>
                      <label>
                        Subscript
                        <CommitInput
                          value={d.subscript ?? ""}
                          disabled={disabled}
                          onCommit={(v) => patchData(i, { subscript: v.trim() })}
                        />
                      </label>
                      <table className="ui-table">
                        <thead>
                          <tr>
                            <th style={{ width: 60 }}>Nº</th>
                            <th>Valor</th>
                            <th style={{ width: 90 }}></th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.values.map((v, k) => (
                            <tr key={`${k}:${v.name}`}>
                              <td>{v.name}</td>
                              <td>
                                <CommitInput
                                  value={v.value}
                                  disabled={disabled}
                                  onCommit={(text) =>
                                    patchData(i, { values: d.values.map((x, j) => (j === k ? { ...x, value: text } : x)) })
                                  }
                                />
                              </td>
                              <td className="studio-inspector-actions">
                                <button
                                  type="button"
                                  className="ui-btn-icon"
                                  aria-label="Mover para cima"
                                  disabled={disabled || k === 0}
                                  onClick={() => swapValues(d, i, k - 1, k)}
                                >
                                  <Icon icon={ArrowUp} size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="ui-btn-icon"
                                  aria-label="Mover para baixo"
                                  disabled={disabled || k === d.values.length - 1}
                                  onClick={() => swapValues(d, i, k, k + 1)}
                                >
                                  <Icon icon={ArrowDown} size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="ui-btn-icon"
                                  aria-label="Remover valor"
                                  disabled={disabled}
                                  onClick={() => patchData(i, { values: renumber(d.values.filter((_, j) => j !== k)) })}
                                >
                                  <Icon icon={Trash2} size={14} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <button
                        type="button"
                        className="ui-btn"
                        disabled={disabled}
                        onClick={() => patchData(i, { values: [...d.values, { name: String(d.values.length + 1), value: "" }] })}
                      >
                        <Icon icon={Plus} size={14} /> Adicionar valor
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="studio-inspector-desc">
        <div className="ui-panel-header">
          <span>Descrição</span>
        </div>
        <div className="studio-inspector-desc-text">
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
      </div>
    </div>
  );
}

export default StudioInspector;
