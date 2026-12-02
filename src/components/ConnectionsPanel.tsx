import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Activity, Braces, Copy, FilePlus, Pencil, Server, Upload, X } from "lucide-react";
import { Icon } from "./Icon";
import type { ConnectionProfile } from "../platform/types";
import { parseServerUrl } from "../utils/serverUrl";
import ExplorerToolbar from "./ExplorerToolbar";
import RootExplorer, { type RootExplorerHandle } from "./RootExplorer";
import SidebarSection from "./SidebarSection";
import { ConnectionEnvTag } from "./EnvTag";
import {
  ENVIRONMENTS,
  environmentColor,
  environmentLabel,
  getConnectionMeta,
  isEnvironment,
  removeConnectionMeta,
  setConnectionMeta,
  type Environment,
} from "../utils/connectionMeta";
import SpecsPanel from "./SpecsPanel";
import type { LogLevel } from "./OutputPanel";

interface ConnectionsPanelProps {
  onOpenDocument: (connectionId: string, namespace: string, name: string, content: string) => void;
  onLog: (message: string, level?: LogLevel) => void;
  onDocumentDeleted?: (connectionId: string, namespace: string, docName: string) => void;
  onDocumentRenamed?: (
    connectionId: string,
    namespace: string,
    oldName: string,
    newName: string,
  ) => void;
  onOpenApiTester?: (connectionId: string, namespace: string, docName: string) => void;
  onOpenAgent?: (connectionId: string, namespace: string) => void;
  onOpenSpec?: (path: string, name: string, content: string) => void;
  onSpecDeleted?: (specPath: string) => void;
  onSpecRenamed?: (oldPath: string, newPath: string, newName: string) => void;
  /** Document of the active editor tab; highlighted in the explorer when it belongs to the shown
   * connection and namespace. */
  activeDocument?: { connectionId: string; namespace: string; docName: string } | null;
  /** Fired when the active connection, its namespace or the namespace list changes. */
  onContextChange?: (context: ServerContextInfo | null) => void;
  /** Which sections are visible. The others stay mounted (display: none) so state survives. */
  view?: "explorer" | "servers" | "specs";
}

/** What the title bar's context chip shows; null when no connection is active. */
export interface ServerContextInfo {
  connectionId: string;
  connectionName: string;
  namespace: string;
  namespaces: string[];
}

export interface ConnectionsPanelHandle {
  /** Reloads the document list — but only if `connectionId`/`namespace` is the one currently shown,
   * so a background write (e.g. the agent saving a file in a namespace the user isn't even looking
   * at right now) doesn't yank the explorer out from under them. Debounced so several writes
   * approved back-to-back (the agent editing a handful of files in one run) coalesce into a single
   * `listDocuments` round trip instead of one per file. */
  refreshDocuments: (connectionId: string, namespace: string) => void;
  /** Opens the multi-class export dialog, pre-selecting the given class names. Lets the editor menu
   * ("Exportar Classe como XML…") route through the same picker as every other export entry point. */
  openExportDialog: (initialDocNames: string[]) => void;
  /** Returns the currently connected server context (sidebar's active connection/namespace), or
   * null when no connection is active. Lets the Welcome page call things like "open class" and
   * "find in files" even when the active tab itself (the welcome tab) has no server context. */
  getActiveContext: () => { connectionId: string; namespace: string } | null;
  /** Reveals a document in the explorer tree (expands its folders, selects and scrolls to it).
   * Returns false when the connection/namespace shown is not the document's, or it is not listed. */
  revealDocument: (connectionId: string, namespace: string, docName: string) => boolean;
  /** Switches the active namespace of the connected server (same as the sidebar's selector). */
  changeNamespace: (namespace: string) => void;
}

const EMPTY_FORM = {
  id: undefined as string | undefined,
  name: "",
  host: "localhost",
  port: 52773,
  https: false,
  pathPrefix: "",
  username: "_SYSTEM",
  namespace: "USER",
  password: "",
  environment: "dev" as Environment,
  /** Custom tag color ("" = use the environment default). Stored in connectionMeta, not the profile. */
  color: "",
};

const ConnectionsPanel = forwardRef<ConnectionsPanelHandle, ConnectionsPanelProps>(
  function ConnectionsPanel(
    {
      onOpenDocument,
      onLog,
      onDocumentDeleted,
      onDocumentRenamed,
      onOpenApiTester,
      onOpenAgent,
      onOpenSpec,
      onSpecDeleted,
      onSpecRenamed,
      activeDocument = null,
      onContextChange,
      view = "explorer",
    }: ConnectionsPanelProps,
    ref,
  ) {
    const [connections, setConnections] = useState<ConnectionProfile[]>([]);
    const [explorerCollapsed, setExplorerCollapsed] = useState(false);
    const [connectionsCollapsed, setConnectionsCollapsed] = useState(false);
    const [specsCollapsed, setSpecsCollapsed] = useState(false);
    const [formOpen, setFormOpen] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);
    const [activeId, setActiveId] = useState<string | null>(null);
    const [namespaces, setNamespaces] = useState<string[]>([]);
    const [activeNamespace, setActiveNamespace] = useState<string>("");
    // Connection whose namespace has been resolved by connect(); the RootExplorer is only mounted
    // from then on, and `rootSession` remounts it on every (re)connect so its list starts empty.
    const [loadedFor, setLoadedFor] = useState<string | null>(null);
    const [rootSession, setRootSession] = useState(0);
    const [overlayHost, setOverlayHost] = useState<HTMLElement | null>(null);
    const [filter, setFilter] = useState("");
    const [showSystemFiles, setShowSystemFiles] = useState(false);
    const [formTest, setFormTest] = useState<
      { state: "testing" } | { state: "ok" | "error"; message: string } | null
    >(null);
    const [connectingTo, setConnectingTo] = useState<string | null>(null);
    const rootRef = useRef<RootExplorerHandle>(null);
    const [confirmRequest, setConfirmRequest] = useState<{
      message: string;
      confirmLabel?: string;
      onConfirm: () => void;
    } | null>(null);
    // Read by refreshDocuments below, which is exposed on the imperative handle and so can be called
    // long after the render that created it — a ref keeps it seeing the current connection/namespace
    // instead of whatever was active when the handle was first built.
    const activeConnectionRef = useRef<{ id: string; namespace: string } | null>(null);

    const hasElectronAPI = typeof window.electronAPI !== "undefined";
    activeConnectionRef.current =
      activeId && activeNamespace ? { id: activeId, namespace: activeNamespace } : null;

    useEffect(() => {
      if (!hasElectronAPI) return;
      window.electronAPI.connections.list().then(setConnections);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    async function refreshConnections() {
      setConnections(await window.electronAPI.connections.list());
    }

    async function saveConnection() {
      const { password, environment, color, ...profile } = form;
      const saved = await window.electronAPI.connections.save(profile, password || undefined);
      setConnectionMeta(saved.id, { environment, color: color || undefined });
      setForm(EMPTY_FORM);
      setFormTest(null);
      setFormOpen(false);
      await refreshConnections();
      onLog(`Conexão "${profile.name || profile.host}" salva.`, "success");
    }

    async function performDeleteConnection(id: string) {
      await window.electronAPI.connections.delete(id);
      removeConnectionMeta(id);
      if (activeId === id) {
        setActiveId(null);
        setLoadedFor(null);
        setNamespaces([]);
      }
      await refreshConnections();
    }

    function requestDeleteConnection(connection: ConnectionProfile) {
      setConfirmRequest({
        message: `Remover a conexão "${connection.name || connection.host}"? As credenciais salvas serão apagadas.`,
        confirmLabel: "Remover",
        onConfirm: () => {
          setConfirmRequest(null);
          void performDeleteConnection(connection.id);
        },
      });
    }

    function editConnection(connection: ConnectionProfile) {
      const meta = getConnectionMeta(connection.id);
      setForm({
        ...connection,
        pathPrefix: connection.pathPrefix ?? "",
        password: "",
        environment: meta?.environment ?? "dev",
        color: meta?.color ?? "",
      });
      setFormTest(null);
      setFormOpen(true);
    }

    function newConnection() {
      setForm(EMPTY_FORM);
      setFormTest(null);
      setFormOpen(true);
    }

    /** Opens the form pre-filled with a copy of the connection (no id, so saving creates a new one).
     * The password lives in the OS keychain and isn't readable here, so it must be typed again. */
    function duplicateConnection(connection: ConnectionProfile) {
      setForm({
        ...connection,
        id: undefined,
        name: `${connection.name || connection.host} (cópia)`,
        pathPrefix: connection.pathPrefix ?? "",
        password: "",
        environment: getConnectionMeta(connection.id)?.environment ?? "dev",
        color: getConnectionMeta(connection.id)?.color ?? "",
      });
      setFormTest(null);
      setFormOpen(true);
    }

    /** The backend only tests saved connections (by id), so this saves the form's current values
     * first, then tests. A new connection gets its id here, so a later "Salvar" updates it instead of
     * creating a duplicate. */
    async function testFormConnection() {
      setFormTest({ state: "testing" });
      try {
        const { password, environment, color, ...profile } = form;
        const saved = await window.electronAPI.connections.save(profile, password || undefined);
        setConnectionMeta(saved.id, { environment, color: color || undefined });
        setForm((current) => ({ ...current, id: saved.id, password: "" }));
        await refreshConnections();
        const info = await window.electronAPI.atelier.test(saved.id);
        setFormTest({ state: "ok", message: `Conexão OK: servidor ${info.version} (API v${info.api})` });
      } catch (error) {
        setFormTest({ state: "error", message: (error as Error).message });
      }
    }

    function handleHostPaste(event: React.ClipboardEvent<HTMLInputElement>) {
      const parsed = parseServerUrl(event.clipboardData.getData("text"));
      if (!parsed) return;
      event.preventDefault();
      setForm((current) => ({ ...current, ...parsed }));
    }

    async function testConnection(id: string) {
      onLog("Testando conexão…");
      try {
        const info = await window.electronAPI.atelier.test(id);
        onLog(`Conexão OK: servidor ${info.version} (API v${info.api})`, "success");
      } catch (error) {
        onLog(`Erro ao testar conexão: ${(error as Error).message}`, "error");
      }
    }

    useImperativeHandle(
      ref,
      () => ({
        refreshDocuments(connectionId: string, namespace: string) {
          const current = activeConnectionRef.current;
          if (!current || current.id !== connectionId || current.namespace !== namespace) return;
          rootRef.current?.refresh();
        },
        getActiveContext() {
          const current = activeConnectionRef.current;
          return current ? { connectionId: current.id, namespace: current.namespace } : null;
        },
        revealDocument(connectionId: string, namespace: string, docName: string) {
          const current = activeConnectionRef.current;
          if (!current || current.id !== connectionId || current.namespace !== namespace) return false;
          return rootRef.current?.reveal(docName) ?? false;
        },
        changeNamespace(namespace: string) {
          const current = activeConnectionRef.current;
          if (!current) return;
          changeNamespace(namespace);
        },
        openExportDialog(initialDocNames: string[]) {
          rootRef.current?.openExportDialog(initialDocNames);
        },
      }),
      [],
    );

    useEffect(() => {
      const connection = activeId ? connections.find((c) => c.id === activeId) : undefined;
      onContextChange?.(
        connection && activeNamespace
          ? {
              connectionId: connection.id,
              connectionName: connection.name || `${connection.host}:${connection.port}`,
              namespace: activeNamespace,
              namespaces,
            }
          : null,
      );
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeId, activeNamespace, namespaces, connections]);

    // The sidebar owns the connection state, so when it unmounts the context is gone.
    useEffect(() => () => onContextChange?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps

    async function connect(connection: ConnectionProfile) {
      const label = connection.name || `${connection.host}:${connection.port}`;
      setActiveId(connection.id);
      setLoadedFor(null);
      setRootSession((session) => session + 1);
      setExplorerCollapsed(false);
      setConnectionsCollapsed(true);
      setConnectingTo(label);
      onLog(`Conectando a "${label}"…`);
      try {
        const availableNamespaces = await window.electronAPI.atelier.listNamespaces(connection.id);
        setNamespaces(availableNamespaces);
        const namespace = availableNamespaces.includes(connection.namespace)
          ? connection.namespace
          : availableNamespaces[0];
        setActiveNamespace(namespace);
        setLoadedFor(connection.id);
        onLog(`Conectado. Namespaces disponíveis: ${availableNamespaces.join(", ")}.`, "success");
        // The connecting overlay stays up until the RootExplorer finishes its first document load
        // (see handleRootLoadSettled); with no namespace there is nothing to load.
        if (!namespace) setConnectingTo(null);
      } catch (error) {
        onLog(`Erro ao conectar: ${(error as Error).message}`, "error");
        setConnectingTo(null);
      }
    }

    function handleRootLoadSettled() {
      setConnectingTo(null);
    }

    function changeNamespace(namespace: string) {
      // Read through the ref: the imperative handle calls this from the render that built it.
      if (namespace === activeConnectionRef.current?.namespace) {
        // Same namespace: no prop change to trigger a load, so reload explicitly (as before).
        rootRef.current?.refresh(true);
        return;
      }
      setActiveNamespace(namespace);
    }

    /** Right-click on the blank area of the explorer: the root's own menu. */
    function handleContextMenu(event: React.MouseEvent<HTMLDivElement>) {
      // Events from the root's portaled dialogs still bubble here through the React tree.
      if (!event.currentTarget.contains(event.target as Node)) return;
      event.preventDefault();
      rootRef.current?.openContextMenu(event.clientX, event.clientY);
    }

    if (!hasElectronAPI) {
      return (
        <div className="sidebar">
          <p className="connection-status">
            Disponível apenas rodando no app desktop. Este recurso usa comandos Tauri com o
            processo principal.
          </p>
        </div>
      );
    }

    return (
      <div className="sidebar" ref={setOverlayHost}>
        <div className="sidebar-view" hidden={view !== "explorer"}>
        <SidebarSection
          title="Explorador"
          collapsed={explorerCollapsed}
          onToggleCollapsed={() => setExplorerCollapsed((value) => !value)}
          actions={
            activeId ? (
              <>
                <button type="button" onClick={() => rootRef.current?.openNewClassDialog()} title="Nova classe" aria-label="Nova classe">
                  <Icon icon={Braces} />
                </button>
                <button type="button" onClick={() => rootRef.current?.openNewFileDialog()} title="Novo arquivo" aria-label="Novo arquivo">
                  <Icon icon={FilePlus} />
                </button>
                <button
                  type="button"
                  onClick={() => rootRef.current?.openExportDialog([])}
                  title="Exportar classes como XML…"
                  aria-label="Exportar classes como XML"
                >
                  <Icon icon={Upload} />
                </button>
              </>
            ) : undefined
          }
        >
          {!activeId ? (
            <p className="connection-status">
              Conecte-se a um servidor na vista Servidores para navegar pelos arquivos.
            </p>
          ) : (
            <div className="documents-list" onContextMenu={handleContextMenu}>
              <label className="namespace-select">
                Namespace
                <select
                  value={activeNamespace}
                  onChange={(event) => changeNamespace(event.target.value)}
                >
                  {namespaces.map((namespace) => (
                    <option key={namespace} value={namespace}>
                      {namespace}
                    </option>
                  ))}
                </select>
              </label>
              <ExplorerToolbar
                filter={filter}
                onFilterChange={setFilter}
                showSystemFiles={showSystemFiles}
                onShowSystemFilesChange={setShowSystemFiles}
                onCollapseAll={() => rootRef.current?.collapseAll()}
                onRefresh={() => rootRef.current?.refresh(true)}
              />
              {loadedFor === activeId && activeNamespace && (
                <RootExplorer
                  key={rootSession}
                  ref={rootRef}
                  connectionId={activeId}
                  namespace={activeNamespace}
                  filter={filter}
                  showSystemFiles={showSystemFiles}
                  activeDocument={activeDocument}
                  overlayHost={overlayHost}
                  onOpenDocument={onOpenDocument}
                  onLog={onLog}
                  onDocumentDeleted={onDocumentDeleted}
                  onDocumentRenamed={onDocumentRenamed}
                  onOpenApiTester={onOpenApiTester}
                  onOpenAgent={onOpenAgent}
                  onLoadSettled={handleRootLoadSettled}
                />
              )}
            </div>
          )}
        </SidebarSection>
        </div>

        <div className="sidebar-view" hidden={view !== "specs"}>
        <SpecsPanel
          connectionId={activeId}
          namespace={activeNamespace || null}
          collapsed={specsCollapsed}
          onToggleCollapsed={() => setSpecsCollapsed((value) => !value)}
          onOpenSpec={onOpenSpec ?? (() => {})}
          onSpecDeleted={onSpecDeleted}
          onSpecRenamed={onSpecRenamed}
          onLog={onLog}
        />
        </div>

        <div className="sidebar-view" hidden={view !== "servers"}>
        <SidebarSection
          title="Conexões"
          collapsed={connectionsCollapsed}
          onToggleCollapsed={() => setConnectionsCollapsed((value) => !value)}
          actions={
            <button type="button" onClick={newConnection} title="Nova conexão">
              +
            </button>
          }
        >
          <ul className="connections-list">
            {connections.map((connection) => (
              <li key={connection.id} className={connection.id === activeId ? "active" : ""}>
                <span
                  className="connection-name"
                  onClick={() => connect(connection)}
                  title="Conectar e ver arquivos"
                >
                  <Icon icon={Server} /> {connection.name || `${connection.host}:${connection.port}`}
                </span>
                <ConnectionEnvTag connectionId={connection.id} />
                <button
                  type="button"
                  onClick={() => testConnection(connection.id)}
                  title="Testar conexão"
                  aria-label="Testar conexão"
                >
                  <Icon icon={Activity} />
                </button>
                <button
                  type="button"
                  onClick={() => duplicateConnection(connection)}
                  title="Duplicar"
                  aria-label="Duplicar"
                >
                  <Icon icon={Copy} />
                </button>
                <button type="button" onClick={() => editConnection(connection)} title="Editar" aria-label="Editar">
                  <Icon icon={Pencil} />
                </button>
                <button
                  type="button"
                  onClick={() => requestDeleteConnection(connection)}
                  title="Remover"
                  aria-label="Remover"
                >
                  <Icon icon={X} />
                </button>
              </li>
            ))}
            {connections.length === 0 && (
              <li className="connections-empty">Nenhuma conexão ainda.</li>
            )}
          </ul>
        </SidebarSection>
        </div>

        {formOpen && (
          <div className="modal-overlay" onClick={() => setFormOpen(false)}>
            <div className="modal" onClick={(event) => event.stopPropagation()}>
              <h4>{form.id ? "Editar conexão" : "Nova conexão"}</h4>
              <label>
                Nome
                <input
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                />
              </label>
              <label>
                Host
                <input
                  value={form.host}
                  placeholder="host ou cole uma URL (https://host:porta/prefixo)"
                  onPaste={handleHostPaste}
                  onChange={(event) => setForm({ ...form, host: event.target.value })}
                />
              </label>
              <label>
                Porta
                <input
                  type="number"
                  value={form.port}
                  onChange={(event) => setForm({ ...form, port: Number(event.target.value) })}
                />
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={form.https}
                  onChange={(event) => setForm({ ...form, https: event.target.checked })}
                />
                HTTPS
              </label>
              <label>
                Prefixo do caminho
                <input
                  value={form.pathPrefix}
                  placeholder="/prefixo (opcional)"
                  onChange={(event) => setForm({ ...form, pathPrefix: event.target.value })}
                />
              </label>
              <label>
                Ambiente
                <select
                  value={form.environment}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (isEnvironment(value)) setForm({ ...form, environment: value });
                  }}
                >
                  {ENVIRONMENTS.map((env) => (
                    <option key={env} value={env}>
                      {environmentLabel(env)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Cor da tag (opcional)
                <span className="env-color-row">
                  <input
                    type="color"
                    value={form.color || environmentColor({ environment: form.environment })}
                    onChange={(event) => setForm({ ...form, color: event.target.value })}
                  />
                  {form.color && (
                    <button type="button" onClick={() => setForm({ ...form, color: "" })}>
                      Usar padrão
                    </button>
                  )}
                </span>
              </label>
              <label>
                Namespace padrão
                <input
                  value={form.namespace}
                  onChange={(event) => setForm({ ...form, namespace: event.target.value })}
                />
              </label>
              <label>
                Usuário
                <input
                  value={form.username}
                  onChange={(event) => setForm({ ...form, username: event.target.value })}
                />
              </label>
              <label>
                Senha
                <input
                  type="password"
                  value={form.password}
                  placeholder={form.id ? "(mantém a senha salva se em branco)" : ""}
                  onChange={(event) => setForm({ ...form, password: event.target.value })}
                />
              </label>
              {formTest && (
                <div className={`connection-test-result ${formTest.state}`} role="status">
                  {formTest.state === "testing" ? "Testando…" : formTest.message}
                </div>
              )}
              <div className="modal-actions">
                <button
                  type="button"
                  onClick={testFormConnection}
                  disabled={formTest?.state === "testing" || !form.host.trim()}
                >
                  {formTest?.state === "testing" ? "Testando…" : "Testar"}
                </button>
                <button type="button" onClick={saveConnection}>
                  Salvar
                </button>
                <button type="button" onClick={() => setFormOpen(false)}>
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}

        {connectingTo && (
          <div className="connecting-overlay" role="status">
            <div className="connecting-loader" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <div className="connecting-message">
              Conectando ao servidor <strong>{connectingTo}</strong>
              <span className="connecting-dots" aria-hidden="true">
                <span>.</span>
                <span>.</span>
                <span>.</span>
              </span>
            </div>
          </div>
        )}

        {confirmRequest && (
          <div className="modal-overlay" onClick={() => setConfirmRequest(null)}>
            <div className="modal" onClick={(event) => event.stopPropagation()}>
              <h4>Confirmar</h4>
              <p>{confirmRequest.message}</p>
              <div className="modal-actions">
                <button type="button" onClick={confirmRequest.onConfirm}>
                  {confirmRequest.confirmLabel ?? "Confirmar"}
                </button>
                <button type="button" onClick={() => setConfirmRequest(null)}>
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  },
);

export default ConnectionsPanel;
