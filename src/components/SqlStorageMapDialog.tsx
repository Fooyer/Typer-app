import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Icon } from "./Icon";
import { replaceRawBlocks, validateXmlBlock, type StorageModel } from "../utils/udlStorage";
import { sqlMapBlocks } from "../utils/inspectorModel";

interface Props {
  model: StorageModel;
  readOnly?: boolean;
  onOk: (model: StorageModel) => void;
  onCancel: () => void;
}

interface Block {
  /** Index in model.raw, or null for a block added in this dialog. */
  index: number | null;
  xml: string;
}

const NEW_MAP = '<SQLMap name="NovoMapa">\n<Global>^Global</Global>\n</SQLMap>';

/** Raw editor for the `<SQLMap>` blocks of an SQL storage (one monospace textarea per map). */
function SqlStorageMapDialog({ model, readOnly, onOk, onCancel }: Props) {
  const [blocks, setBlocks] = useState<Block[]>(() => sqlMapBlocks(model).map((b) => ({ index: b.index, xml: b.xml })));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const ro = readOnly === true;
  const errors = blocks.map((b) => validateXmlBlock(b.xml));
  const invalid = errors.some((e) => e !== null);

  function confirm() {
    const edits = new Map<number, string | null>();
    for (const original of sqlMapBlocks(model)) {
      const kept = blocks.find((b) => b.index === original.index);
      edits.set(original.index, kept ? kept.xml.trim() : null);
    }
    const added = blocks.filter((b) => b.index === null).map((b) => b.xml.trim());
    onOk(replaceRawBlocks(model, edits, added));
  }

  return (
    <div className="modal-overlay">
      <div className="modal studio-dialog studio-dialog-wide" role="dialog" aria-modal="true" aria-label="SQL Storage Map">
        <h4>SQL Storage Map</h4>
        <div className="studio-dialog-maps">
          {blocks.length === 0 && <div className="ui-empty">Nenhum mapa SQL.</div>}
          {blocks.map((b, i) => (
            <div className="studio-dialog-map" key={i}>
              <div className="studio-dialog-map-head">
                <span>Mapa {i + 1}</span>
                <button
                  type="button"
                  className="ui-btn ui-btn-icon"
                  disabled={ro}
                  aria-label="Remover mapa"
                  title="Remover mapa"
                  onClick={() => setBlocks(blocks.filter((_, k) => k !== i))}
                >
                  <Icon icon={Trash2} size={14} />
                </button>
              </div>
              <textarea
                className="ui-textarea studio-dialog-xml"
                spellCheck={false}
                rows={Math.min(14, Math.max(4, b.xml.split("\n").length + 1))}
                value={b.xml}
                disabled={ro}
                onChange={(e) => setBlocks(blocks.map((x, k) => (k === i ? { ...x, xml: e.target.value } : x)))}
              />
              {errors[i] && <div className="studio-dialog-error">{errors[i]}</div>}
            </div>
          ))}
        </div>
        <div className="studio-dialog-buttons">
          <button type="button" className="ui-btn" disabled={ro} onClick={() => setBlocks([...blocks, { index: null, xml: NEW_MAP }])}>
            <Icon icon={Plus} size={14} /> Adicionar mapa
          </button>
        </div>
        <div className="modal-actions">
          {ro ? (
            <button type="button" onClick={onCancel}>
              Fechar
            </button>
          ) : (
            <>
              <button type="button" disabled={invalid} onClick={confirm}>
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

export default SqlStorageMapDialog;
