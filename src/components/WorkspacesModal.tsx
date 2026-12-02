import { useEffect, useMemo, useRef, useState } from "react";
import { Lock } from "lucide-react";
import { Icon } from "./Icon";
import { ConnectionEnvTag } from "./EnvTag";
import type { ConnectionProfile } from "../platform/types";
import {
  activeWorkspace,
  addRoot,
  createWorkspace,
  deleteWorkspace,
  removeRoot,
  renameWorkspace,
  setActiveWorkspace,
  updateWorkspaces,
  useWorkspaces,
} from "../utils/workspaces";
import { defaultNamespace, rootDescription, validateNewRoot, validateWorkspaceName } from "../utils/workspaceForm";

const hasElectronAPI = typeof window.electronAPI !== "undefined";

type NameEdit = { mode: "create" | "rename"; value: string } | null;

function AddRootForm({ workspaceId, connections }: { workspaceId: string; connections: ConnectionProfile[] }) {
  const state = useWorkspaces();
  const workspace = state.workspaces.find((w) => w.id === workspaceId);
  const [connectionId, setConnectionId] = useState("");
  const [namespaces, setNamespaces] = useState<string[]>([]);
  const [namespace, setNamespace] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNamespaces([]);
    setNamespace("");
    setError(null);
    if (!connectionId || !hasElectronAPI) return;
    let cancelled = false;
    setLoading(true);
    window.electronAPI.atelier
      .listNamespaces(connectionId)
      .then((list) => {
        if (cancelled) return;
        const own = connections.find((c) => c.id === connectionId)?.namespace;
        setNamespaces(list);
        setNamespace(defaultNamespace(own, list));
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connectionId, connections]);

  const validation = validateNewRoot(workspace?.roots ?? [], connectionId, namespace);
  const duplicate = validation === "Já existe no workspace";

  function add() {
    if (validation) return;
    updateWorkspaces((s) => addRoot(s, workspaceId, { connectionId, namespace }));
  }

  return (
    <div className="workspaces-add-root">
      <h4>Adicionar raiz</h4>
      <div className="workspaces-add-row">
        <select aria-label="Conexão" value={connectionId} onChange={(e) => setConnectionId(e.target.value)}>
          <option value="">Conexão…</option>
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Namespace"
          value={namespace}
          disabled={!connectionId || loading || !!error}
          onChange={(e) => setNamespace(e.target.value)}
        >
          {loading && <option value="">Carregando…</option>}
          {!loading && !namespaces.length && <option value="">Namespace…</option>}
          {namespaces.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <button type="button" className="workspaces-btn" disabled={!!validation} onClick={add}>
          Adicionar
        </button>
      </div>
      {error && <div className="workspaces-error">Falha ao listar namespaces: {error}</div>}
      {duplicate && <div className="workspaces-hint">Já existe no workspace</div>}
    </div>
  );
}

function WorkspacesModal({ onClose }: { onClose: () => void }) {
  const state = useWorkspaces();
  const [selectedId, setSelectedId] = useState(() => activeWorkspace(state).id);
  const [connections, setConnections] = useState<ConnectionProfile[]>([]);
  const [nameEdit, setNameEdit] = useState<NameEdit>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const previousFocus = useRef<Element | null>(document.activeElement);

  const selected = state.workspaces.find((w) => w.id === selectedId) ?? state.workspaces[0];
  const connectionById = useMemo(() => new Map(connections.map((c) => [c.id, c])), [connections]);
  const nameError = nameEdit
    ? validateWorkspaceName(nameEdit.value, state.workspaces, nameEdit.mode === "rename" ? selected.id : undefined)
    : null;

  useEffect(() => {
    if (!hasElectronAPI) return;
    window.electronAPI.connections
      .list()
      .then(setConnections)
      .catch(() => setConnections([]));
  }, []);

  // Give focus back to whatever opened the modal.
  useEffect(() => {
    const opener = previousFocus.current;
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      // Esc closes the innermost thing first: an inline edit or confirmation, then the modal.
      if (nameEdit) setNameEdit(null);
      else if (confirmDelete) setConfirmDelete(false);
      else onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, nameEdit, confirmDelete]);

  function select(id: string) {
    setSelectedId(id);
    setNameEdit(null);
    setConfirmDelete(false);
  }

  function commitName() {
    if (!nameEdit || nameError) return;
    if (nameEdit.mode === "create") {
      const before = new Set(state.workspaces.map((w) => w.id));
      const next = updateWorkspaces((s) => createWorkspace(s, nameEdit.value));
      const created = next.workspaces.find((w) => !before.has(w.id));
      if (created) setSelectedId(created.id);
    } else {
      updateWorkspaces((s) => renameWorkspace(s, selected.id, nameEdit.value));
    }
    setNameEdit(null);
  }

  function doDelete() {
    const next = updateWorkspaces((s) => deleteWorkspace(s, selected.id));
    setSelectedId(next.activeId);
    setConfirmDelete(false);
  }

  const onlyOne = state.workspaces.length <= 1;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal workspaces-modal"
        role="dialog"
        aria-label="Gerenciar workspaces"
        onClick={(e) => e.stopPropagation()}
      >
        <h4>Gerenciar workspaces</h4>
        <div className="workspaces-body">
          <div className="workspaces-list-pane">
            <ul className="workspaces-list" role="listbox" aria-label="Workspaces">
              {state.workspaces.map((w) => (
                <li
                  key={w.id}
                  role="option"
                  aria-selected={w.id === selected.id}
                  className={`workspaces-item${w.id === selected.id ? " selected" : ""}`}
                  onClick={() => select(w.id)}
                >
                  <span className="workspaces-item-name">{w.name}</span>
                  {w.id === state.activeId && <span className="workspaces-active-badge">ativo</span>}
                </li>
              ))}
            </ul>
            {nameEdit ? (
              <div className="workspaces-name-edit">
                <input
                  autoFocus
                  aria-label={nameEdit.mode === "create" ? "Nome do novo workspace" : "Novo nome"}
                  value={nameEdit.value}
                  placeholder="Nome do workspace"
                  onChange={(e) => setNameEdit({ ...nameEdit, value: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitName();
                    }
                  }}
                />
                {nameEdit.value && nameError && <div className="workspaces-error">{nameError}</div>}
              </div>
            ) : confirmDelete ? (
              <div className="workspaces-confirm">
                <span>Excluir “{selected.name}”?</span>
                <button type="button" className="workspaces-btn danger" onClick={doDelete}>
                  Excluir
                </button>
                <button type="button" className="workspaces-btn" onClick={() => setConfirmDelete(false)}>
                  Cancelar
                </button>
              </div>
            ) : (
              <div className="workspaces-buttons">
                <button
                  type="button"
                  className="workspaces-btn"
                  onClick={() => setNameEdit({ mode: "create", value: "" })}
                >
                  Novo
                </button>
                <button
                  type="button"
                  className="workspaces-btn"
                  onClick={() => setNameEdit({ mode: "rename", value: selected.name })}
                >
                  Renomear
                </button>
                <button
                  type="button"
                  className="workspaces-btn"
                  disabled={onlyOne}
                  title={onlyOne ? "Não é possível excluir o único workspace" : undefined}
                  onClick={() => setConfirmDelete(true)}
                >
                  Excluir
                </button>
                <button
                  type="button"
                  className="workspaces-btn"
                  disabled={selected.id === state.activeId}
                  onClick={() => updateWorkspaces((s) => setActiveWorkspace(s, selected.id))}
                >
                  Tornar ativo
                </button>
              </div>
            )}
          </div>
          <div className="workspaces-roots-pane">
            <h4>Raízes de “{selected.name}”</h4>
            {selected.roots.length === 0 ? (
              <div className="workspaces-hint">Nenhuma raiz. Adicione uma conexão e um namespace abaixo.</div>
            ) : (
              <ul className="workspaces-roots">
                {selected.roots.map((root) => (
                  <li key={root.id} className="workspaces-root">
                    <ConnectionEnvTag connectionId={root.connectionId} />
                    <span className="workspaces-root-text">
                      {rootDescription(connectionById.get(root.connectionId)?.name, root.namespace)}
                      {root.label && <span className="workspaces-root-label"> — {root.label}</span>}
                    </span>
                    {root.readOnly && <Icon icon={Lock} size={12} />}
                    <button
                      type="button"
                      className="workspaces-btn"
                      onClick={() => updateWorkspaces((s) => removeRoot(s, selected.id, root.id))}
                    >
                      Remover
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <AddRootForm workspaceId={selected.id} connections={connections} />
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

export default WorkspacesModal;
