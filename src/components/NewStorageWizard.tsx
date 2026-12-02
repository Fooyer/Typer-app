import { useEffect, useState } from "react";
import {
  defaultStorageLocations,
  validateStorageName,
  type NewStorageOptions,
} from "../utils/udlStorage";

interface Props {
  className: string;
  /** Names of the storages the class already has. */
  existingNames: string[];
  onFinish: (options: NewStorageOptions) => void;
  onCancel: () => void;
}

/** Studio-style "New Storage" wizard: page 1 name/type/description, page 2 global locations. */
function NewStorageWizard({ className, existingNames, onFinish, onCancel }: Props) {
  const defaults = defaultStorageLocations(className);
  const [page, setPage] = useState(1);
  const [name, setName] = useState("Default");
  const [kind, setKind] = useState<NewStorageOptions["kind"]>("persistent");
  const [customClass, setCustomClass] = useState("");
  const [description, setDescription] = useState("");
  const [dataLocation, setDataLocation] = useState(defaults.dataLocation);
  const [indexLocation, setIndexLocation] = useState(defaults.indexLocation);
  const [idLocation, setIdLocation] = useState(defaults.idLocation);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const nameError = validateStorageName(name, existingNames);
  const customError = kind === "custom" && !customClass.trim() ? "Informe a classe de storage." : null;
  const blocked = nameError !== null || customError !== null;
  const hasSecondPage = kind === "persistent";

  function finish() {
    if (blocked) return;
    onFinish({
      name: name.trim(),
      kind,
      customClass: kind === "custom" ? customClass.trim() : undefined,
      description: description.trim() || undefined,
      ...(kind === "persistent" ? { dataLocation, indexLocation, idLocation } : {}),
    });
  }

  return (
    <div className="modal-overlay">
      <div className="modal studio-dialog" role="dialog" aria-modal="true" aria-label="Novo Storage">
        <h4>Novo Storage — {page === 1 ? "Nome, Tipo, Descrição" : "Características globais"}</h4>
        {page === 1 ? (
          <div className="studio-dialog-form">
            <label>
              Nome do Storage
              <input className="ui-input" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
            </label>
            {nameError && <div className="studio-dialog-error">{nameError}</div>}
            <fieldset className="studio-dialog-radios">
              <legend>Tipo de Storage</legend>
              <label>
                <input type="radio" name="storage-kind" checked={kind === "persistent"} onChange={() => setKind("persistent")} />
                Storage persistente (%Storage.Persistent)
              </label>
              <label>
                <input type="radio" name="storage-kind" checked={kind === "sql"} onChange={() => setKind("sql")} />
                Storage SQL (%Storage.SQL)
              </label>
              <label>
                <input type="radio" name="storage-kind" checked={kind === "custom"} onChange={() => setKind("custom")} />
                Storage customizado
              </label>
              {kind === "custom" && (
                <input
                  className="ui-input"
                  placeholder="Nome da classe de storage"
                  value={customClass}
                  onChange={(e) => setCustomClass(e.target.value)}
                />
              )}
            </fieldset>
            {customError && <div className="studio-dialog-error">{customError}</div>}
            <label>
              Descrição
              <textarea
                className="ui-textarea"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
          </div>
        ) : (
          <div className="studio-dialog-form">
            <label>
              DataLocation
              <input className="ui-input" value={dataLocation} onChange={(e) => setDataLocation(e.target.value)} />
            </label>
            <label>
              IndexLocation
              <input className="ui-input" value={indexLocation} onChange={(e) => setIndexLocation(e.target.value)} />
            </label>
            <label>
              IdLocation
              <input className="ui-input" value={idLocation} onChange={(e) => setIdLocation(e.target.value)} />
            </label>
          </div>
        )}
        <div className="modal-actions">
          <button type="button" disabled={page === 1} onClick={() => setPage(1)}>
            Voltar
          </button>
          <button type="button" disabled={page === 2 || !hasSecondPage || blocked} onClick={() => setPage(2)}>
            Avançar
          </button>
          <button type="button" disabled={blocked} onClick={finish}>
            Concluir
          </button>
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}

export default NewStorageWizard;
