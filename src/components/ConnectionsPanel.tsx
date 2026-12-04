import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  Activity,
  Braces,
  ChevronDown,
  ChevronRight,
  Check,
  Copy,
  FilePlus,
  ArrowLeftRight,
  Lock,
  Pencil,
  RefreshCw,
  Server,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Icon } from "./Icon";
import type { ConnectionProfile } from "../platform/types";
import { parseServerUrl } from "../utils/serverUrl";
import ExplorerToolbar from "./ExplorerToolbar";
import ImportStudioServersModal from "./ImportStudioServersModal";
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
import {
  activeWorkspace,
  addRoot,
  getWorkspaces,
  pruneConnections,
  removeRoot,
  updateRoot,
  updateWorkspaces,
  useWorkspaces,
  type WorkspaceRoot,
} from "../utils/workspaces";
import {
  findMatchingRoots,
  orderForActive,
  resolveActiveRootId,
  rootHeaderLabel,
} from "../utils/explorerRoots";
import {
  buildRootMenu,
  flattenNamespaceItems,
  type RootMenuAction,
  type RootMenuItemId,
} from "../utils/rootMenu";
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
  /** "Comparar com…" on a document; undefined hides the item (fewer than two workspace roots). */
  onCompareDocument?: (connectionId: string, namespace: string, docName: string) => void;
  onOpenAgent?: (connectionId: string, namespace: string) => void;
  onOpenSpec?: (path: string, name: string, content: string) => void;
  onSpecDeleted?: (specPath: string) => void;
  onSpecRenamed?: (oldPath: string, newPath: string, newName: string) => void;
  onGenerateSpecsWithAgent?: (connectionId: string, namespace: string, prompt: string) => void;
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
  /** Opens the "Importar servidores do Studio" preview (reads the Windows registry). */
  openStudioImport: () => void;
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
      onCompareDocument,
      onOpenAgent,
      onOpenSpec,
      onSpecDeleted,
      onSpecRenamed,
      onGenerateSpecsWithAgent,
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
    const [studioImportOpen, setStudioImportOpen] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);
    const workspaceState = useWorkspaces();
    const roots = activeWorkspace(workspaceState).roots;
    const [requestedActiveRootId, setRequestedActiveRootId] = useState<string | null>(null);
    const activeRootId = resolveActiveRootId(roots, requestedActiveRootId);
    const activeRoot = roots.find((r) => r.id === activeRootId) ?? null;
    // Roots currently expanded, and roots expanded at least once: those stay mounted (hidden when
    // collapsed) so their documents, tree state and class index survive, while never-opened roots
    // are not loaded at all.
    const [openRoots, setOpenRoots] = useState<ReadonlySet<string>>(new Set());
    const [visitedRoots, setVisitedRoots] = useState<ReadonlySet<string>>(new Set());
    const [rootStatus, setRootStatus] = useState<
      Record<string, { loading: boolean; error: string | null }>
    >({});
    const [namespacesByConnection, setNamespacesByConnection] = useState<Record<string, string[]>>({});
    const [overlayHost, setOverlayHost] = useState<HTMLElement | null>(null);
    const [filter, setFilter] = useState("");
    const [showSystemFiles, setShowSystemFiles] = useState(false);
    const [formTest, setFormTest] = useState<
      { state: "testing" } | { state: "ok" | "error"; message: string } | null
    >(null);
    const [connectingTo, setConnectingTo] = useState<string | null>(null);
    const rootHandles = useRef(new Map<string, RootExplorerHandle>());
    // Menu actions waiting for a root's RootExplorer to mount (the root was never expanded).
    const pendingActions = useRef(new Map<string, RootMenuAction>());
    const [rootMenu, setRootMenu] = useState<
      { rootId: string; x: number; y: number; submenu: boolean } | null
    >(null);
    // Root whose first load ends the "Conectando…" overlay.
    const pendingConnectRootRef = useRef<string | null>(null);
    const namespaceRequests = useRef(new Map<string, Promise<string[]>>());
    const [confirmRequest, setConfirmRequest] = useState<{
      message: string;
      confirmLabel?: string;
      onConfirm: () => void;
    } | null>(null);
    // The imperative handle is built once and called long after the render that created it, so it
    // reads the active root through a ref (updated synchronously on activation, and every render)
    // and the roots through the workspace store, instead of closing over stale values.
    const activeRootIdRef = useRef<string | null>(null);
    activeRootIdRef.current = activeRootId;
    const openRootsRef = useRef(openRoots);
    openRootsRef.current = openRoots;

    const hasElectronAPI = typeof window.electronAPI !== "undefined";

    useEffect(() => {
      if (!hasElectronAPI) return;
      window.electronAPI.connections.list().then((list) => {
        setConnections(list);
        updateWorkspaces((state) =>
          pruneConnections(
            state,
            list.map((c) => c.id),
          ),
        );
      });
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
      const remaining = await window.electronAPI.connections.list();
      setConnections(remaining);
      updateWorkspaces((state) =>
        pruneConnections(
          state,
          remaining.map((c) => c.id),
        ),
      );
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

    /** The active workspace's roots, read from the store (never stale, unlike a render closure). */
    function currentRoots(): WorkspaceRoot[] {
      return activeWorkspace(getWorkspaces()).roots;
    }

    function currentActiveRoot(): WorkspaceRoot | null {
      const list = currentRoots();
      const id = resolveActiveRootId(list, activeRootIdRef.current);
      return list.find((r) => r.id === id) ?? null;
    }

    function activeHandle(): RootExplorerHandle | undefined {
      const root = currentActiveRoot();
      return root ? rootHandles.current.get(root.id) : undefined;
    }

    function activateRoot(rootId: string) {
      activeRootIdRef.current = rootId;
      setRequestedActiveRootId(rootId);
    }

    function expandRoot(rootId: string) {
      setOpenRoots((current) => (current.has(rootId) ? current : new Set(current).add(rootId)));
      setVisitedRoots((current) => (current.has(rootId) ? current : new Set(current).add(rootId)));
    }

    function toggleRoot(rootId: string) {
      if (openRootsRef.current.has(rootId)) {
        setOpenRoots((current) => {
          const next = new Set(current);
          next.delete(rootId);
          return next;
        });
      } else {
        expandRoot(rootId);
      }
    }

    /** Namespaces of a connection, fetched once and cached; concurrent callers share one request. */
    function ensureNamespaces(connectionId: string): Promise<string[]> {
      const pending = namespaceRequests.current.get(connectionId);
      if (pending) return pending;
      const request = window.electronAPI.atelier
        .listNamespaces(connectionId)
        .then((list) => {
          setNamespacesByConnection((current) => ({ ...current, [connectionId]: list }));
          return list;
        })
        .catch((error) => {
          // Forget the failure so a later activation can retry; the effect below does not loop.
          namespaceRequests.current.delete(connectionId);
          onLog(`Erro ao listar namespaces: ${(error as Error).message}`, "error");
          return [] as string[];
        });
      namespaceRequests.current.set(connectionId, request);
      return request;
    }

    useImperativeHandle(
      ref,
      () => ({
        refreshDocuments(connectionId: string, namespace: string) {
          for (const root of findMatchingRoots(currentRoots(), connectionId, namespace)) {
            rootHandles.current.get(root.id)?.refresh();
          }
        },
        getActiveContext() {
          const root = currentActiveRoot();
          return root ? { connectionId: root.connectionId, namespace: root.namespace } : null;
        },
        revealDocument(connectionId: string, namespace: string, docName: string) {
          const matches = orderForActive(
            findMatchingRoots(currentRoots(), connectionId, namespace),
            activeRootIdRef.current,
          );
          for (const root of matches) {
            const handle = rootHandles.current.get(root.id);
            if (handle && openRootsRef.current.has(root.id) && handle.reveal(docName)) return true;
          }
          // Matching root that is collapsed: expand it, then reveal once it has laid out.
          const collapsed = matches.find(
            (root) => rootHandles.current.has(root.id) && !openRootsRef.current.has(root.id),
          );
          if (collapsed) {
            expandRoot(collapsed.id);
            setTimeout(() => rootHandles.current.get(collapsed.id)?.reveal(docName), 50);
            return true;
          }
          return false;
        },
        changeNamespace(namespace: string) {
          changeNamespace(namespace);
        },
        openExportDialog(initialDocNames: string[]) {
          activeHandle()?.openExportDialog(initialDocNames);
        },
        openStudioImport() {
          setStudioImportOpen(true);
        },
      }),
      [],
    );

    // The active root is always expanded (and so loaded) when it becomes active.
    useEffect(() => {
      if (activeRootId) expandRoot(activeRootId);
    }, [activeRootId]);

    // The chip and the namespace selector need the active connection's namespaces.
    const activeConnectionId = activeRoot?.connectionId ?? null;
    useEffect(() => {
      if (activeConnectionId && hasElectronAPI) void ensureNamespaces(activeConnectionId);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeConnectionId]);

    const activeNamespace = activeRoot?.namespace ?? "";
    const activeNamespaces = activeConnectionId ? (namespacesByConnection[activeConnectionId] ?? []) : [];

    useEffect(() => {
      const connection = activeConnectionId
        ? connections.find((c) => c.id === activeConnectionId)
        : undefined;
      onContextChange?.(
        connection && activeNamespace
          ? {
              connectionId: connection.id,
              connectionName: connection.name || `${connection.host}:${connection.port}`,
              namespace: activeNamespace,
              namespaces: activeNamespaces,
            }
          : null,
      );
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeConnectionId, activeNamespace, namespacesByConnection, connections]);

    // The sidebar owns the connection state, so when it unmounts the context is gone.
    useEffect(() => () => onContextChange?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps

    /** Connecting = adding (or re-activating) the connection's root in the active workspace. */
    async function connect(connection: ConnectionProfile) {
      const label = connection.name || `${connection.host}:${connection.port}`;
      setExplorerCollapsed(false);
      setConnectionsCollapsed(true);
      setConnectingTo(label);
      onLog(`Conectando a "${label}"…`);
      try {
        const availableNamespaces = await window.electronAPI.atelier.listNamespaces(connection.id);
        setNamespacesByConnection((current) => ({ ...current, [connection.id]: availableNamespaces }));
        const namespace = availableNamespaces.includes(connection.namespace)
          ? connection.namespace
          : availableNamespaces[0];
        onLog(`Conectado. Namespaces disponíveis: ${availableNamespaces.join(", ")}.`, "success");
        if (!namespace) {
          setConnectingTo(null);
          return;
        }
        const workspaceId = activeWorkspace(getWorkspaces()).id;
        const find = () => findMatchingRoots(currentRoots(), connection.id, namespace)[0];
        if (!find()) {
          updateWorkspaces((state) =>
            addRoot(state, workspaceId, { connectionId: connection.id, namespace }),
          );
        }
        const root = find();
        if (!root) {
          setConnectingTo(null);
          return;
        }
        // The overlay stays up until this root's (re)load settles (see handleRootLoadSettled).
        pendingConnectRootRef.current = root.id;
        activateRoot(root.id);
        expandRoot(root.id);
        // Already mounted (reconnecting): reload it. Otherwise mounting does the first load.
        rootHandles.current.get(root.id)?.refresh(true);
      } catch (error) {
        onLog(`Erro ao conectar: ${(error as Error).message}`, "error");
        setConnectingTo(null);
      }
    }

    function handleRootLoadSettled(rootId: string) {
      if (pendingConnectRootRef.current !== rootId) return;
      pendingConnectRootRef.current = null;
      setConnectingTo(null);
    }

    /** Switches a root (the active one by default) to another namespace of its connection. */
    function changeNamespace(namespace: string, rootId?: string) {
      const workspace = activeWorkspace(getWorkspaces());
      const root = rootId ? currentRoots().find((r) => r.id === rootId) : currentActiveRoot();
      if (!root || !namespace) return;
      if (namespace === root.namespace) {
        // Same namespace: no prop change to trigger a load, so reload explicitly (as before).
        rootHandles.current.get(root.id)?.refresh(true);
        return;
      }
      const next = updateWorkspaces((state) =>
        updateRoot(state, workspace.id, root.id, { namespace }),
      );
      const nextRoots = activeWorkspace(next).roots;
      if (nextRoots.find((r) => r.id === root.id)?.namespace === namespace) return;
      // Refused: another root already shows that namespace of this connection. Go to it instead.
      const existing = findMatchingRoots(nextRoots, root.connectionId, namespace)[0];
      if (existing) {
        activateRoot(existing.id);
        onLog(`O namespace ${namespace} já está aberto como outra raiz; ela foi ativada.`);
      }
    }

    /** Right-click on the blank area of a root: that root's own menu. */
    function handleRootContextMenu(rootId: string, event: React.MouseEvent<HTMLDivElement>) {
      // Events from the root's portaled dialogs still bubble here through the React tree.
      if (!event.currentTarget.contains(event.target as Node)) return;
      event.preventDefault();
      activateRoot(rootId);
      rootHandles.current.get(rootId)?.openContextMenu(event.clientX, event.clientY);
    }

    function runHandleAction(handle: RootExplorerHandle, action: RootMenuAction) {
      if (action === "refresh") handle.refresh(true);
      else if (action === "newFile") handle.openNewFileDialog();
      else if (action === "newClass") handle.openNewClassDialog();
      else handle.openExportDialog([]);
    }

    /** Runs a handle action on a root, expanding it first; if it isn't mounted yet the action waits
     * for the mount (see the ref callback in renderRoot). */
    function runRootAction(rootId: string, action: RootMenuAction) {
      const handle = rootHandles.current.get(rootId);
      expandRoot(rootId);
      if (handle) {
        runHandleAction(handle, action);
      } else {
        pendingActions.current.set(rootId, action);
      }
    }

    /** Called when a root's RootExplorer mounts. Mounting already loads, so "refresh" is dropped. */
    function consumePendingAction(rootId: string, handle: RootExplorerHandle) {
      const action = pendingActions.current.get(rootId);
      if (!action) return;
      pendingActions.current.delete(rootId);
      if (action === "refresh") return;
      setTimeout(() => runHandleAction(handle, action), 0);
    }

    function openRootMenu(rootId: string, x: number, y: number) {
      const root = currentRoots().find((r) => r.id === rootId);
      if (!root) return;
      activateRoot(rootId);
      setRootMenu({ rootId, x, y, submenu: false });
      if (hasElectronAPI) void ensureNamespaces(root.connectionId);
    }

    function performRemoveRoot(rootId: string) {
      const workspace = activeWorkspace(getWorkspaces());
      updateWorkspaces((state) => removeRoot(state, workspace.id, rootId));
      pendingActions.current.delete(rootId);
      rootHandles.current.delete(rootId);
      const without = <T,>(set: ReadonlySet<T>, value: T) => {
        if (!set.has(value)) return set;
        const next = new Set(set);
        next.delete(value);
        return next;
      };
      setOpenRoots((current) => without(current, rootId));
      setVisitedRoots((current) => without(current, rootId));
      setRootStatus((current) => {
        if (!(rootId in current)) return current;
        const { [rootId]: _removed, ...rest } = current;
        return rest;
      });
      if (pendingConnectRootRef.current === rootId) {
        pendingConnectRootRef.current = null;
        setConnectingTo(null);
      }
    }

    function handleRootMenuItem(root: WorkspaceRoot, id: RootMenuItemId) {
      setRootMenu(null);
      if (id === "readOnly") {
        const workspace = activeWorkspace(getWorkspaces());
        updateWorkspaces((state) =>
          updateRoot(state, workspace.id, root.id, { readOnly: !root.readOnly }),
        );
      } else if (id === "remove") {
        performRemoveRoot(root.id);
      } else if (id !== "namespace") {
        runRootAction(root.id, id);
      }
    }

    // The root menu closes on any outside click and on Esc.
    useEffect(() => {
      if (!rootMenu) return;
      const close = () => setRootMenu(null);
      const onKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") setRootMenu(null);
      };
      window.addEventListener("click", close);
      window.addEventListener("keydown", onKey);
      return () => {
        window.removeEventListener("click", close);
        window.removeEventListener("keydown", onKey);
      };
    }, [rootMenu]);

    function renderRootMenu() {
      if (!rootMenu) return null;
      const root = roots.find((r) => r.id === rootMenu.rootId);
      if (!root) return null;
      const connection = connections.find((c) => c.id === root.connectionId);
      const { missing } = rootHeaderLabel(root, connection);
      const known = namespacesByConnection[root.connectionId];
      const items = buildRootMenu({
        root,
        missing,
        namespaces: known ?? [],
        loading: known === undefined,
      });
      const icons: Record<RootMenuItemId, typeof Check> = {
        refresh: RefreshCw,
        newFile: FilePlus,
        newClass: Braces,
        export: Upload,
        namespace: ArrowLeftRight,
        readOnly: Lock,
        remove: Trash2,
      };
      const left = Math.max(0, Math.min(rootMenu.x, window.innerWidth - 190));
      const top = Math.max(0, Math.min(rootMenu.y, window.innerHeight - 230));
      return (
        <ul
          className="context-menu"
          role="menu"
          style={{ left, top }}
          onContextMenu={(event) => event.preventDefault()}
        >
          {items.map((item) => {
            const separatorBefore = item.id === "readOnly" || item.id === "remove";
            const checkIcon = item.checked !== undefined;
            return (
              <li
                key={item.id}
                role={checkIcon ? "menuitemcheckbox" : "menuitem"}
                aria-checked={checkIcon ? item.checked : undefined}
                aria-haspopup={item.submenu ? "menu" : undefined}
                className={`${item.disabled ? "disabled" : ""}${item.submenu ? " has-submenu" : ""}${separatorBefore ? " separator-before" : ""}`}
                onMouseEnter={() =>
                  setRootMenu((current) =>
                    current && current.submenu !== !!item.submenu && !item.disabled
                      ? { ...current, submenu: !!item.submenu }
                      : current,
                  )
                }
                onClick={(event) => {
                  if (item.submenu) {
                    event.stopPropagation();
                    setRootMenu((current) => current && { ...current, submenu: true });
                    return;
                  }
                  handleRootMenuItem(root, item.id);
                }}
              >
                <span className="menu-icon">
                  {checkIcon ? (
                    item.checked ? <Icon icon={Check} size={14} /> : null
                  ) : (
                    <Icon icon={icons[item.id]} size={14} />
                  )}
                </span>
                {item.label}
                {item.submenu && (
                  <span className="menu-submenu-arrow">
                    <Icon icon={ChevronRight} size={12} />
                  </span>
                )}
                {item.submenu && rootMenu.submenu && !item.disabled && (
                  <ul className="context-menu context-submenu" role="menu">
                    {flattenNamespaceItems({
                      namespaces: known ?? [],
                      current: root.namespace,
                      loading: known === undefined,
                    }).map((ns) => (
                      <li
                        key={ns.id}
                        role="menuitemradio"
                        aria-checked={ns.checked}
                        className={ns.disabled ? "disabled" : undefined}
                        onClick={() => {
                          setRootMenu(null);
                          if (ns.namespace) changeNamespace(ns.namespace, root.id);
                        }}
                      >
                        <span className="menu-icon">
                          {ns.checked ? <Icon icon={Check} size={14} /> : null}
                        </span>
                        {ns.label}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      );
    }

    function renderRoot(root: WorkspaceRoot) {
      const connection = connections.find((c) => c.id === root.connectionId);
      const { text, missing } = rootHeaderLabel(root, connection);
      const open = openRoots.has(root.id);
      const status = rootStatus[root.id];
      return (
        <section
          key={root.id}
          className={`explorer-root${root.id === activeRootId ? " active" : ""}${open ? " open" : ""}`}
          onMouseDownCapture={() => activateRoot(root.id)}
          onFocusCapture={() => activateRoot(root.id)}
        >
          <div
            className={`explorer-root-header${missing ? " missing" : ""}`}
            role="button"
            tabIndex={0}
            aria-expanded={open}
            title={missing ? `Conexão ${root.connectionId} não existe mais` : text}
            onClick={() => toggleRoot(root.id)}
            onContextMenu={(event) => {
              event.preventDefault();
              openRootMenu(root.id, event.clientX, event.clientY);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                toggleRoot(root.id);
              } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                event.preventDefault();
                const rect = event.currentTarget.getBoundingClientRect();
                openRootMenu(root.id, rect.left, rect.bottom);
              }
            }}
          >
            <Icon icon={open ? ChevronDown : ChevronRight} size={12} />
            <span className="explorer-root-title">{text}</span>
            {root.readOnly && (
              <span className="explorer-root-lock" title="Só leitura" aria-label="Só leitura">
                <Icon icon={Lock} size={11} />
              </span>
            )}
            <ConnectionEnvTag connectionId={root.connectionId} />
            {status?.loading && (
              <span className="explorer-root-status" title="Carregando…" aria-label="Carregando">
                …
              </span>
            )}
            {status?.error && !status.loading && (
              <span className="explorer-root-status error" title={status.error} aria-label="Erro">
                !
              </span>
            )}
          </div>
          {visitedRoots.has(root.id) && (
            <div
              className="explorer-root-body"
              hidden={!open}
              onContextMenu={(event) => handleRootContextMenu(root.id, event)}
            >
              <RootExplorer
                ref={(handle) => {
                  if (handle) {
                    rootHandles.current.set(root.id, handle);
                    consumePendingAction(root.id, handle);
                  } else rootHandles.current.delete(root.id);
                }}
                connectionId={root.connectionId}
                namespace={root.namespace}
                filter={filter}
                showSystemFiles={showSystemFiles}
                activeDocument={activeDocument}
                overlayHost={overlayHost}
                onOpenDocument={(connectionId, namespace, name, content) => {
                  activateRoot(root.id);
                  onOpenDocument(connectionId, namespace, name, content);
                }}
                onLog={onLog}
                onDocumentDeleted={onDocumentDeleted}
                onDocumentRenamed={onDocumentRenamed}
                onOpenApiTester={onOpenApiTester}
                onCompareDocument={onCompareDocument}
                onOpenAgent={onOpenAgent}
                onLoadSettled={() => handleRootLoadSettled(root.id)}
                onStatusChange={(next) =>
                  setRootStatus((current) => {
                    const previous = current[root.id];
                    return previous?.loading === next.loading && previous.error === next.error
                      ? current
                      : { ...current, [root.id]: next };
                  })
                }
              />
            </div>
          )}
        </section>
      );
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
            activeRoot ? (
              <>
                <button type="button" onClick={() => activeHandle()?.openNewClassDialog()} title="Nova classe" aria-label="Nova classe">
                  <Icon icon={Braces} />
                </button>
                <button type="button" onClick={() => activeHandle()?.openNewFileDialog()} title="Novo arquivo" aria-label="Novo arquivo">
                  <Icon icon={FilePlus} />
                </button>
                <button
                  type="button"
                  onClick={() => activeHandle()?.openExportDialog([])}
                  title="Exportar classes como XML…"
                  aria-label="Exportar classes como XML"
                >
                  <Icon icon={Upload} />
                </button>
              </>
            ) : undefined
          }
        >
          {!activeRoot ? (
            <p className="connection-status">
              Conecte-se a um servidor na vista Servidores para navegar pelos arquivos.
            </p>
          ) : (
            <div className="documents-list">
              <label className="namespace-select">
                Namespace
                <select
                  value={activeNamespace}
                  onChange={(event) => changeNamespace(event.target.value)}
                >
                  {(activeNamespaces.includes(activeNamespace)
                    ? activeNamespaces
                    : [activeNamespace, ...activeNamespaces]
                  ).map((namespace) => (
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
                onCollapseAll={() => {
                  for (const handle of rootHandles.current.values()) handle.collapseAll();
                }}
                onRefresh={() => {
                  for (const [id, handle] of rootHandles.current) {
                    if (openRoots.has(id)) handle.refresh(true);
                  }
                }}
              />
              <div className="explorer-roots">{roots.map(renderRoot)}</div>
            </div>
          )}
        </SidebarSection>
        </div>
        {renderRootMenu()}
        {studioImportOpen && (
          <ImportStudioServersModal
            onLog={onLog}
            onImported={async (count) => {
              if (count > 0) await refreshConnections();
            }}
            onClose={() => setStudioImportOpen(false)}
          />
        )}

        <div className="sidebar-view" hidden={view !== "specs"}>
        <SpecsPanel
          connectionId={activeConnectionId}
          namespace={activeNamespace || null}
          collapsed={specsCollapsed}
          onToggleCollapsed={() => setSpecsCollapsed((value) => !value)}
          onOpenSpec={onOpenSpec ?? (() => {})}
          onSpecDeleted={onSpecDeleted}
          onSpecRenamed={onSpecRenamed}
          onGenerateWithAgent={
            onGenerateSpecsWithAgent && activeConnectionId && activeNamespace
              ? (text) => onGenerateSpecsWithAgent(activeConnectionId, activeNamespace, text)
              : undefined
          }
          onLog={onLog}
        />
        </div>

        <div className="sidebar-view" hidden={view !== "servers"}>
        <SidebarSection
          title="Conexões"
          collapsed={connectionsCollapsed}
          onToggleCollapsed={() => setConnectionsCollapsed((value) => !value)}
          actions={
            <>
              <button type="button" onClick={() => setStudioImportOpen(true)} title="Importar do Studio…">
                Studio
              </button>
              <button type="button" onClick={newConnection} title="Nova conexão">
                +
              </button>
            </>
          }
        >
          <ul className="connections-list">
            {connections.map((connection) => (
              <li
                key={connection.id}
                className={connection.id === activeConnectionId ? "active" : ""}
              >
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
