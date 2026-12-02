import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Icon } from "./Icon";
import type { StorageData, StorageModel } from "../utils/udlStorage";

interface Props {
  model: StorageModel;
  /** Property names of the class, offered as suggestions for the value cells. */
  propertyNames: string[];
  /** Read-only document: fields are disabled and only "Fechar" is offered. */
  readOnly?: boolean;
  onOk: (model: StorageModel) => void;
  onCancel: () => void;
}

const STRUCTURES = ["listnode", "subnode", "node", "vector"];

function cloneData(data: StorageData[]): StorageData[] {
  return data.map((d) => ({ ...d, values: d.values.map((v) => ({ ...v })) }));
}

/** Studio-style "Data Nodes" editor: works on a copy and only reports it on OK. */
function StorageDataNodesDialog({ model, propertyNames, readOnly, onOk, onCancel }: Props) {
  const [data, setData] = useState<StorageData[]>(() => cloneData(model.data));
  const [sel, setSel] = useState(0);
  const [valueSel, setValueSel] = useState<number | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const node: StorageData | undefined = data[sel];
  const duplicate = node ? data.some((d, i) => i !== sel && d.name === node.name) : false;
  const invalid = data.some((d, i) => !d.name.trim() || data.some((x, j) => j !== i && x.name === d.name));

  function patchNode(patch: Partial<StorageData>) {
    setData((prev) =>
      prev.map((d, i) => {
        if (i !== sel) return d;
        const next: StorageData = { ...d, ...patch };
        for (const key of ["attribute", "structure", "subscript"] as const) if (!next[key]) delete next[key];
        return next;
      }),
    );
  }

  function addNode() {
    let n = data.length + 1;
    while (data.some((d) => d.name === `Data${n}`)) n++;
    setData([...data, { name: `Data${n}`, structure: "listnode", values: [] }]);
    setSel(data.length);
    setValueSel(null);
  }

  function removeNode() {
    if (!node) return;
    setData(data.filter((_, i) => i !== sel));
    setSel(Math.max(0, sel - 1));
    setValueSel(null);
  }

  const renumber = (values: StorageData["values"]) =>
    values.every((v) => /^\d+$/.test(v.name)) ? values.map((v, i) => ({ ...v, name: String(i + 1) })) : values;

  function addValue() {
    if (!node) return;
    const values = [...node.values, { name: String(node.values.length + 1), value: "" }];
    patchNode({ values });
    setValueSel(values.length - 1);
  }

  function removeValue() {
    if (!node || valueSel === null) return;
    patchNode({ values: renumber(node.values.filter((_, i) => i !== valueSel)) });
    setValueSel(null);
  }

  function moveValue(delta: -1 | 1) {
    if (!node || valueSel === null) return;
    const to = valueSel + delta;
    if (to < 0 || to >= node.values.length) return;
    const values = node.values.map((v) => ({ ...v }));
    [values[valueSel].value, values[to].value] = [values[to].value, values[valueSel].value];
    patchNode({ values });
    setValueSel(to);
  }

  const ro = readOnly === true;
  const listId = "storage-dialog-props";

  return (
    <div className="modal-overlay">
      <div className="modal studio-dialog studio-dialog-wide" role="dialog" aria-modal="true" aria-label="Data Nodes">
        <h4>Data Nodes</h4>
        <div className="studio-dialog-split">
          <div className="studio-dialog-col studio-dialog-nodes">
            <div className="studio-dialog-list" role="listbox" aria-label="Nós Data">
              {data.length === 0 && <div className="ui-empty">Nenhum nó Data.</div>}
              {data.map((d, i) => (
                <div
                  key={i}
                  role="option"
                  aria-selected={i === sel}
                  className={`studio-dialog-item${i === sel ? " selected" : ""}`}
                  onClick={() => {
                    setSel(i);
                    setValueSel(null);
                  }}
                >
                  {d.name || "(sem nome)"}
                </div>
              ))}
            </div>
            <div className="studio-dialog-buttons">
              <button type="button" className="ui-btn" disabled={ro} onClick={addNode}>
                <Icon icon={Plus} size={14} /> Adicionar
              </button>
              <button type="button" className="ui-btn" disabled={ro || !node} onClick={removeNode}>
                <Icon icon={Trash2} size={14} /> Remover
              </button>
            </div>
          </div>
          <div className="studio-dialog-col studio-dialog-detail">
            {node ? (
              <>
                <div className="studio-dialog-fields">
                  <label>
                    Nome
                    <input
                      className="ui-input"
                      value={node.name}
                      disabled={ro}
                      onChange={(e) => patchNode({ name: e.target.value })}
                    />
                  </label>
                  <label>
                    Attribute
                    <input
                      className="ui-input"
                      value={node.attribute ?? ""}
                      disabled={ro}
                      onChange={(e) => patchNode({ attribute: e.target.value })}
                    />
                  </label>
                  <label>
                    Structure
                    <select
                      className="ui-select"
                      value={node.structure ?? ""}
                      disabled={ro}
                      onChange={(e) => patchNode({ structure: e.target.value })}
                    >
                      <option value="">(nenhum)</option>
                      {STRUCTURES.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                      {node.structure && !STRUCTURES.includes(node.structure) && <option>{node.structure}</option>}
                    </select>
                  </label>
                  <label>
                    Subscript
                    <input
                      className="ui-input"
                      value={node.subscript ?? ""}
                      disabled={ro}
                      onChange={(e) => patchNode({ subscript: e.target.value })}
                    />
                  </label>
                  {duplicate && <div className="studio-dialog-error">Já existe um nó Data com este nome.</div>}
                </div>
                <div className="studio-dialog-values">
                  <table className="ui-table">
                    <thead>
                      <tr>
                        <th style={{ width: 56 }}>Nº</th>
                        <th>Valor (propriedade)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {node.values.map((v, k) => (
                        <tr key={k} className={k === valueSel ? "studio-dialog-row-selected" : undefined} onClick={() => setValueSel(k)}>
                          <td>{v.name}</td>
                          <td>
                            <input
                              className="ui-input"
                              list={listId}
                              value={v.value}
                              disabled={ro}
                              onFocus={() => setValueSel(k)}
                              onChange={(e) =>
                                patchNode({
                                  values: node.values.map((x, j) => (j === k ? { ...x, value: e.target.value } : x)),
                                })
                              }
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <datalist id={listId}>
                    <option value="%%CLASSNAME" />
                    {propertyNames.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>
                <div className="studio-dialog-buttons">
                  <button type="button" className="ui-btn" disabled={ro} onClick={addValue}>
                    <Icon icon={Plus} size={14} /> Adicionar
                  </button>
                  <button type="button" className="ui-btn" disabled={ro || valueSel === null} onClick={removeValue}>
                    <Icon icon={Trash2} size={14} /> Remover
                  </button>
                  <button
                    type="button"
                    className="ui-btn"
                    disabled={ro || valueSel === null || valueSel === 0}
                    onClick={() => moveValue(-1)}
                  >
                    <Icon icon={ArrowUp} size={14} /> Subir
                  </button>
                  <button
                    type="button"
                    className="ui-btn"
                    disabled={ro || valueSel === null || valueSel === node.values.length - 1}
                    onClick={() => moveValue(1)}
                  >
                    <Icon icon={ArrowDown} size={14} /> Descer
                  </button>
                </div>
              </>
            ) : (
              <div className="ui-empty">Selecione ou adicione um nó Data.</div>
            )}
          </div>
        </div>
        <div className="modal-actions">
          {ro ? (
            <button type="button" onClick={onCancel}>
              Fechar
            </button>
          ) : (
            <>
              <button type="button" disabled={invalid} onClick={() => onOk({ ...model, data })}>
                OK
              </button>
              <button type="button" onClick={onCancel}>
                Cancelar
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default StorageDataNodesDialog;
