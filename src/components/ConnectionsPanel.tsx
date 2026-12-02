import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Activity, Bot, Braces, Copy, FilePlus, Pencil, PlugZap, Server, Trash2, Upload, X } from "lucide-react";
import { Icon } from "./Icon";
import type { ConnectionProfile, AtelierDocNameEntry } from "../platform/types";
import {
  buildDocumentTree,
  collectFiles,
  docParentPath,
  parentPath,
  rehomeDocName,
  collectClassFiles,
  type TreeFile,
  type TreeFolder,
  type TreeNode,
} from "../utils/documentTree";
import { isNoiseDocument } from "../utils/documentFilters";
import { matchesGlob } from "../utils/glob";
import { parseServerUrl } from "../utils/serverUrl";
import { classSourceToExportXml, combineExportXml } from "../utils/classXmlExport";
import { mapWithConcurrency } from "../utils/concurrency";
import { setKnownClasses } from "../monaco/classIndex";
import { treeStateKey } from "../utils/treeState";
import ExplorerToolbar from "./ExplorerToolbar";
import FileExplorer, { type FileExplorerHandle } from "./FileExplorer";
import ExportClassesModal from "./ExportClassesModal";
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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

const CLASS_TEMPLATE = (fullName: string) => [
  `Class ${fullName} Extends %RegisteredObject`,
  "{",
  "",
  "}",
  "",
];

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
    const [allDocuments, setAllDocuments] = useState<AtelierDocNameEntry[]>([]);
    const [filter, setFilter] = useState("");
    const [showSystemFiles, setShowSystemFiles] = useState(false);
    const [contextMenu, setContextMenu] = useState<{
      x: number;
      y: number;
      node: TreeNode | null;
      selectedNodes: TreeNode[];
    } | null>(null);
    const [newClassDialogOpen, setNewClassDialogOpen] = useState(false);
    const [newClassName, setNewClassName] = useState("");
    const [newFileDialogOpen, setNewFileDialogOpen] = useState(false);
    const [newFileName, setNewFileName] = useState("");
    const [exportDialogOpen, setExportDialogOpen] = useState(false);
    const [exportInitial, setExportInitial] = useState<string[]>([]);
    const [exportSession, setExportSession] = useState(0);
    const [formTest, setFormTest] = useState<
      { state: "testing" } | { state: "ok" | "error"; message: string } | null
    >(null);
    const [connectingTo, setConnectingTo] = useState<string | null>(null);
    const fileExplorerRef = useRef<FileExplorerHandle>(null);
    const [confirmRequest, setConfirmRequest] = useState<{
      message: string;
      confirmLabel?: string;
      onConfirm: () => void;
    } | null>(null);
    // Read by refreshDocuments below, which is exposed on the imperative handle and so can be called
    // long after the render that created it — a ref keeps it seeing the current connection/namespace
    // instead of whatever was active when the handle was first built.
    const activeConnectionRef = useRef<{ id: string; namespace: string } | null>(null);
    const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const availableClassNames = useMemo(
      () => allDocuments.filter((doc) => doc.name.toLowerCase().endsWith(".cls")).map((doc) => doc.name),
      [allDocuments],
    );

    const hasElectronAPI = typeof window.electronAPI !== "undefined";
    activeConnectionRef.current =
      activeId && activeNamespace ? { id: activeId, namespace: activeNamespace } : null;

    const filteredDocuments = useMemo(
      () =>
        allDocuments.filter(
          (doc) => (showSystemFiles || !isNoiseDocument(doc.name)) && matchesGlob(filter, doc.name),
        ),
      [allDocuments, filter, showSystemFiles],
    );

    // Rebuilding the tree is O(documents) and every render that skips this memo (e.g. opening a
    // context menu, typing in the new-connection form) would otherwise redo it and hand FileExplorer a
    // brand-new `nodes` array — even though nothing about the file list changed — which in turn forces
    // its own memoized row-flattening to redo its work too. Keyed on filteredDocuments so it only
    // recomputes when the visible document set actually changes.
    const documentTree = useMemo(() => buildDocumentTree(filteredDocuments), [filteredDocuments]);

    useEffect(() => {
      if (!hasElectronAPI) return;
      window.electronAPI.connections.list().then(setConnections);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      if (!contextMenu) return;
      const close = () => setContextMenu(null);
      window.addEventListener("click", close);
      return () => window.removeEventListener("click", close);
    }, [contextMenu]);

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
        setAllDocuments([]);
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

    async function loadDocuments(id: string, namespace: string) {
      onLog(`Listando arquivos em ${namespace}…`);
      try {
        const docs = await window.electronAPI.atelier.listDocuments(id, namespace);
        setAllDocuments(docs);
        setKnownClasses(
          docs
            .filter((doc) => doc.name.toLowerCase().endsWith(".cls"))
            .map((doc) => doc.name.replace(/\.cls$/i, "")),
        );
        onLog(
          docs.length
            ? `${docs.length} arquivo(s) encontrado(s) em ${namespace}.`
            : `Nenhum arquivo encontrado em ${namespace}.`,
        );
      } catch (error) {
        onLog(`Erro ao listar arquivos: ${(error as Error).message}`, "error");
        setAllDocuments([]);
      }
    }

    useEffect(() => {
      return () => {
        if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        refreshDocuments(connectionId: string, namespace: string) {
          const current = activeConnectionRef.current;
          if (!current || current.id !== connectionId || current.namespace !== namespace) return;
          if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
          refreshDebounceRef.current = setTimeout(() => {
            refreshDebounceRef.current = null;
            void loadDocuments(connectionId, namespace);
          }, 300);
        },
        getActiveContext() {
          const current = activeConnectionRef.current;
          return current ? { connectionId: current.id, namespace: current.namespace } : null;
        },
        revealDocument(connectionId: string, namespace: string, docName: string) {
          const current = activeConnectionRef.current;
          if (!current || current.id !== connectionId || current.namespace !== namespace) return false;
          return fileExplorerRef.current?.revealDocument(docName) ?? false;
        },
        changeNamespace(namespace: string) {
          const current = activeConnectionRef.current;
          if (!current) return;
          setActiveNamespace(namespace);
          void loadDocuments(current.id, namespace);
        },
        openExportDialog(initialDocNames: string[]) {
          setExportInitial(initialDocNames);
          setExportSession((session) => session + 1);
          setExportDialogOpen(true);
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
      setAllDocuments([]);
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
        onLog(`Conectado. Namespaces disponíveis: ${availableNamespaces.join(", ")}.`, "success");
        await loadDocuments(connection.id, namespace);
      } catch (error) {
        onLog(`Erro ao conectar: ${(error as Error).message}`, "error");
      } finally {
        setConnectingTo(null);
      }
    }

    function changeNamespace(namespace: string) {
      setActiveNamespace(namespace);
      if (activeId) void loadDocuments(activeId, namespace);
    }

    async function openDocument(name: string) {
      if (!activeId || !activeNamespace) return;
      onLog(`Abrindo ${name}…`);
      try {
        const doc = await window.electronAPI.atelier.getDocument(activeId, activeNamespace, name);
        onOpenDocument(activeId, activeNamespace, name, doc.content.join("\n"));
      } catch (error) {
        onLog(`Erro ao abrir ${name}: ${(error as Error).message}`, "error");
      }
    }

    function openNewClassDialog(prefix = "") {
      setNewClassName(prefix);
      setNewClassDialogOpen(true);
    }

    async function submitNewClass() {
      if (!activeId || !activeNamespace || !newClassName.trim()) return;
      const fullName = newClassName.trim().replace(/\.cls$/i, "");
      const docName = `${fullName}.cls`;
      setNewClassDialogOpen(false);
      setNewClassName("");
      onLog(`Criando ${docName}…`);
      try {
        const template = CLASS_TEMPLATE(fullName);
        await window.electronAPI.atelier.saveDocument(activeId, activeNamespace, docName, template);
        onLog(`${docName} criado.`, "success");
        await loadDocuments(activeId, activeNamespace);
        onOpenDocument(activeId, activeNamespace, docName, template.join("\n"));
      } catch (error) {
        onLog(`Erro ao criar ${docName}: ${(error as Error).message}`, "error");
      }
    }

    function openNewFileDialog(prefix = "") {
      setNewFileName(prefix);
      setNewFileDialogOpen(true);
    }

    /** Unlike classes, a generic document (markdown notes, plain text, …) has no fixed extension or
     * package convention to fill in for the user — they type the whole thing, "/" and all, the same
     * way non-.cls docs are already addressed everywhere else (see splitSegments in
     * documentTree.ts), and this just saves it empty for them to start writing in. */
    async function submitNewFile() {
      if (!activeId || !activeNamespace) return;
      const docName = newFileName.trim();
      if (!docName) return;
      const lastSegment = docName.slice(docName.lastIndexOf("/") + 1);
      if (!lastSegment.includes(".")) {
        onLog(`"${docName}" precisa de uma extensão (ex: "notas.md").`, "error");
        return;
      }
      setNewFileDialogOpen(false);
      setNewFileName("");
      onLog(`Criando ${docName}…`);
      try {
        await window.electronAPI.atelier.saveDocument(activeId, activeNamespace, docName, [""]);
        onLog(`${docName} criado.`, "success");
        await loadDocuments(activeId, activeNamespace);
        onOpenDocument(activeId, activeNamespace, docName, "");
      } catch (error) {
        onLog(`Erro ao criar ${docName}: ${(error as Error).message}`, "error");
      }
    }

    function handleContextMenu(event: React.MouseEvent) {
      event.preventDefault();
      setContextMenu({ x: event.clientX, y: event.clientY, node: null, selectedNodes: [] });
    }

    function handleNodeContextMenu(
      node: TreeNode,
      x: number,
      y: number,
      selectedNodes: TreeNode[],
    ) {
      setContextMenu({ x, y, node, selectedNodes });
    }

    function requestRename(node: TreeNode) {
      setContextMenu(null);
      fileExplorerRef.current?.startRename(node);
    }

    /** Renames a single document on the server (get → fix Class decl line if present → save →
     * compile → delete old). Shared by leaf renames (F2 on a file) and every file swept up by a
     * folder rename or a drag-and-drop move — those are just this, run once per affected file. */
    async function renameOneDocument(oldDocName: string, newDocName: string): Promise<boolean> {
      if (!activeId || !activeNamespace) return false;
      if (newDocName === oldDocName) return true;
      if (newDocName.toLowerCase() === oldDocName.toLowerCase()) {
        // IRIS resolves class/routine names case-insensitively, so "renaming" to a name that only
        // differs in letter case doesn't create a separate document — the save silently lands back
        // on the same existing one (confirmed: this previously corrupted the class's own declaration
        // line without ever creating the "new" name, then failed to compile it). Refuse instead of
        // risking that half-done state.
        onLog(
          `Não é possível renomear "${oldDocName}" para "${newDocName}": o IRIS não diferencia maiúsculas de minúsculas em nomes de classes/rotinas, então isso não conta como um nome novo. Escolha um nome que difira em mais que a capitalização.`,
          "error",
        );
        return false;
      }
      onLog(`Renomeando ${oldDocName} para ${newDocName}…`);
      try {
        const doc = await window.electronAPI.atelier.getDocument(
          activeId,
          activeNamespace,
          oldDocName,
        );
        let lines = doc.content;
        if (oldDocName.toLowerCase().endsWith(".cls")) {
          const oldFullName = oldDocName.replace(/\.cls$/i, "");
          const newFullName = newDocName.replace(/\.cls$/i, "");
          const declIndex = lines.findIndex((line) => /^\s*Class\s+/i.test(line));
          if (declIndex >= 0) {
            lines = [...lines];
            lines[declIndex] = lines[declIndex].replace(
              new RegExp(escapeRegExp(oldFullName)),
              newFullName,
            );
          }
        }
        await window.electronAPI.atelier.saveDocument(activeId, activeNamespace, newDocName, lines);
        const output = await window.electronAPI.atelier.compile(activeId, activeNamespace, [
          newDocName,
        ]);
        output.forEach((line) => onLog(line, "info"));
        await window.electronAPI.atelier.deleteDocument(activeId, activeNamespace, oldDocName);
        onDocumentRenamed?.(activeId, activeNamespace, oldDocName, newDocName);
        onLog(`${oldDocName} renomeado para ${newDocName}.`, "success");
        return true;
      } catch (error) {
        onLog(`Erro ao renomear ${oldDocName}: ${(error as Error).message}`, "error");
        return false;
      }
    }

    /** Renames every file under a moved/renamed folder, then reloads the tree once at the end. */
    async function renameBatch(pairs: { oldDocName: string; newDocName: string }[], label: string) {
      if (!activeId || !activeNamespace) return;
      const toRename = pairs.filter((pair) => pair.oldDocName !== pair.newDocName);
      if (toRename.length === 0) return;
      onLog(`Movendo ${label}: ${toRename.length} arquivo(s)…`);
      let okCount = 0;
      for (const { oldDocName, newDocName } of toRename) {
        if (await renameOneDocument(oldDocName, newDocName)) okCount++;
      }
      await loadDocuments(activeId, activeNamespace);
      onLog(
        `${label}: ${okCount}/${toRename.length} arquivo(s) movido(s).`,
        okCount === toRename.length ? "success" : "error",
      );
    }

    async function handleRename(node: TreeNode, newValue: string) {
      if (!activeId || !activeNamespace) return;
      if (node.type === "file") {
        const ext = node.name.includes(".") ? node.name.slice(node.name.lastIndexOf(".") + 1) : "";
        let newLeaf = newValue;
        if (ext && !newLeaf.toLowerCase().endsWith(`.${ext.toLowerCase()}`))
          newLeaf = `${newLeaf}.${ext}`;
        const prefix = node.docName.slice(0, node.docName.length - node.name.length);
        const newDocName = `${prefix}${newLeaf}`;
        if (await renameOneDocument(node.docName, newDocName))
          await loadDocuments(activeId, activeNamespace);
      } else {
        const parent = parentPath(node.path);
        const newFolderPath = parent ? `${parent}.${newValue}` : newValue;
        const pairs = collectFiles(node).map((file) => ({
          oldDocName: file.docName,
          newDocName: rehomeDocName(file.docName, node.path, newFolderPath),
        }));
        await renameBatch(pairs, `pasta "${node.name}"`);
      }
    }

    function requestMove(source: TreeNode, target: TreeFolder | null) {
      const destination = target ? `"${target.name}"` : "raiz do namespace";
      const label = source.type === "folder" ? `pasta "${source.name}"` : `"${source.name}"`;
      setConfirmRequest({
        message: `Mover ${label} para ${destination}?`,
        confirmLabel: "Mover",
        onConfirm: () => {
          setConfirmRequest(null);
          void handleMove(source, target);
        },
      });
    }

    async function handleMove(source: TreeNode, target: TreeFolder | null) {
      if (!activeId || !activeNamespace) return;
      if (source.type === "folder") {
        const newFolderPath = target ? `${target.path}.${source.name}` : source.name;
        if (newFolderPath === source.path) return;
        const pairs = collectFiles(source).map((file) => ({
          oldDocName: file.docName,
          newDocName: rehomeDocName(file.docName, source.path, newFolderPath),
        }));
        await renameBatch(pairs, `pasta "${source.name}"`);
      } else {
        const oldPrefixPath = docParentPath(source.docName);
        const newPrefixPath = target ? target.path : "";
        if (newPrefixPath === oldPrefixPath) return;
        const newDocName = rehomeDocName(source.docName, oldPrefixPath, newPrefixPath);
        if (await renameOneDocument(source.docName, newDocName))
          await loadDocuments(activeId, activeNamespace);
      }
    }

    function requestDelete(node: TreeFile) {
      setContextMenu(null);
      if (!activeId || !activeNamespace) return;
      const connectionId = activeId;
      const namespace = activeNamespace;
      setConfirmRequest({
        message: `Excluir "${node.docName}"? Esta ação não pode ser desfeita.`,
        confirmLabel: "Excluir",
        onConfirm: () => {
          setConfirmRequest(null);
          void performDelete(connectionId, namespace, node);
        },
      });
    }

    async function performDelete(connectionId: string, namespace: string, node: TreeFile) {
      onLog(`Excluindo ${node.docName}…`);
      try {
        await window.electronAPI.atelier.deleteDocument(connectionId, namespace, node.docName);
        await loadDocuments(connectionId, namespace);
        onDocumentDeleted?.(connectionId, namespace, node.docName);
        onLog(`${node.docName} excluído.`, "success");
      } catch (error) {
        onLog(`Erro ao excluir ${node.docName}: ${(error as Error).message}`, "error");
      }
    }

    function openExportDialog(initial: string[]) {
      setExportInitial(initial);
      setExportSession((session) => session + 1);
      setExportDialogOpen(true);
    }

    function openExportDialogForNodes(nodes: TreeNode[]) {
      setContextMenu(null);
      openExportDialog(collectClassFiles(nodes).map((file) => file.docName));
    }

    async function exportDocNamesAsXml(docNames: string[]) {
      if (!activeId || !activeNamespace) return;
      if (docNames.length === 0) {
        onLog("Nenhuma classe .cls encontrada na seleção.", "error");
        return;
      }
      onLog(`Exportando ${docNames.length} classe(s) como XML…`);
      try {
        const xmls: string[] = new Array(docNames.length);
        let firstClassName = "";
        await mapWithConcurrency(docNames, 4, async (docName, index) => {
          const doc = await window.electronAPI.atelier.getDocument(activeId, activeNamespace, docName);
          const { xml, className } = classSourceToExportXml(doc.content);
          xmls[index] = xml;
          if (index === 0) firstClassName = className;
        });
        const combined = docNames.length === 1 ? xmls[0] : combineExportXml(xmls);
        const suggestedName = docNames.length === 1 ? `${firstClassName}.cls.xml` : "Export.xml";
        const savedPath = await window.electronAPI.files.saveText(suggestedName, combined);
        if (savedPath)
          onLog(`${docNames.length} classe(s) exportada(s) para ${savedPath}.`, "success");
      } catch (error) {
        onLog(`Erro ao exportar: ${(error as Error).message}`, "error");
      }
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
      <div className="sidebar">
        <div className="sidebar-view" hidden={view !== "explorer"}>
        <SidebarSection
          title="Explorador"
          collapsed={explorerCollapsed}
          onToggleCollapsed={() => setExplorerCollapsed((value) => !value)}
          actions={
            activeId ? (
              <>
                <button type="button" onClick={() => openNewClassDialog()} title="Nova classe" aria-label="Nova classe">
                  <Icon icon={Braces} />
                </button>
                <button type="button" onClick={() => openNewFileDialog()} title="Novo arquivo" aria-label="Novo arquivo">
                  <Icon icon={FilePlus} />
                </button>
                <button
                  type="button"
                  onClick={() => openExportDialog([])}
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
                onCollapseAll={() => fileExplorerRef.current?.collapseAll()}
                onRefresh={() => void loadDocuments(activeId, activeNamespace)}
              />
              <FileExplorer
                ref={fileExplorerRef}
                nodes={documentTree}
                onOpenFile={openDocument}
                onNodeContextMenu={handleNodeContextMenu}
                onRename={handleRename}
                onMove={requestMove}
                treeKey={treeStateKey(activeId, activeNamespace)}
                filter={filter}
                activeDocName={
                  activeDocument &&
                  activeDocument.connectionId === activeId &&
                  activeDocument.namespace === activeNamespace
                    ? activeDocument.docName
                    : null
                }
              />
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

        {contextMenu && (
          <ul className="context-menu" style={{ left: contextMenu.x, top: contextMenu.y }}>
            {contextMenu.node === null && (
              <li onClick={() => openNewClassDialog()}><span className="menu-icon"><Icon icon={Braces} size={14} /></span>Nova Classe…</li>
            )}
            {contextMenu.node === null && (
              <li onClick={() => openNewFileDialog()}><span className="menu-icon"><Icon icon={FilePlus} size={14} /></span>Novo Arquivo…</li>
            )}
            {contextMenu.node === null && onOpenAgent && (
              <li
                onClick={() => {
                  setContextMenu(null);
                  if (activeId && activeNamespace) onOpenAgent(activeId, activeNamespace);
                }}
              >
                <span className="menu-icon"><Icon icon={Bot} size={14} /></span>Abrir agente (opencode)…
              </li>
            )}
            {contextMenu.selectedNodes.length > 1 && (
              <li onClick={() => openExportDialogForNodes(contextMenu.selectedNodes)}>
                <span className="menu-icon"><Icon icon={Upload} size={14} /></span>Exportar {contextMenu.selectedNodes.length} itens como XML…
              </li>
            )}
            {contextMenu.selectedNodes.length <= 1 &&
              contextMenu.node?.type === "folder" &&
              (() => {
                const folder = contextMenu.node as TreeFolder;
                return (
                  <>
                    <>
                      <li onClick={() => openNewClassDialog(`${folder.path}.`)}>
                        <span className="menu-icon"><Icon icon={Braces} size={14} /></span>Nova Classe aqui…
                      </li>
                      <li onClick={() => openNewFileDialog(`${folder.path.replace(/\./g, "/")}/`)}>
                        <span className="menu-icon"><Icon icon={FilePlus} size={14} /></span>Novo Arquivo aqui…
                      </li>
                      <li onClick={() => requestRename(folder)}><span className="menu-icon"><Icon icon={Pencil} size={14} /></span>Renomear…</li>
                      <li onClick={() => openExportDialogForNodes([folder])}>
                        <span className="menu-icon"><Icon icon={Upload} size={14} /></span>Exportar pasta como XML…
                      </li>
                    </>
                  </>
                );
              })()}
            {contextMenu.selectedNodes.length <= 1 &&
              contextMenu.node?.type === "file" &&
              (() => {
                const file = contextMenu.node as TreeFile;
                return (
                  <>
                    <li onClick={() => requestRename(file)}><span className="menu-icon"><Icon icon={Pencil} size={14} /></span>Renomear…</li>
                    {file.docName.toLowerCase().endsWith(".cls") && (
                      <li onClick={() => openExportDialogForNodes([file])}><span className="menu-icon"><Icon icon={Upload} size={14} /></span>Exportar como XML…</li>
                    )}
                    {file.docName.toLowerCase().endsWith(".cls") && onOpenApiTester && (
                      <li
                        onClick={() => {
                          setContextMenu(null);
                          if (activeId && activeNamespace)
                            onOpenApiTester(activeId, activeNamespace, file.docName);
                        }}
                      >
                        <span className="menu-icon"><Icon icon={PlugZap} size={14} /></span>Testar Rotas da API…
                      </li>
                    )}
                    <li onClick={() => requestDelete(file)}><span className="menu-icon"><Icon icon={Trash2} size={14} /></span>Excluir</li>
                  </>
                );
              })()}
          </ul>
        )}

        {newClassDialogOpen && (
          <div className="modal-overlay" onClick={() => setNewClassDialogOpen(false)}>
            <div className="modal" onClick={(event) => event.stopPropagation()}>
              <h4>Nova Classe</h4>
              <input
                autoFocus
                value={newClassName}
                onChange={(event) => setNewClassName(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && submitNewClass()}
                placeholder="Pacote.NomeDaClasse"
              />
              <div className="modal-actions">
                <button type="button" onClick={submitNewClass}>
                  Criar
                </button>
                <button type="button" onClick={() => setNewClassDialogOpen(false)}>
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}

        {newFileDialogOpen && (
          <div className="modal-overlay" onClick={() => setNewFileDialogOpen(false)}>
            <div className="modal" onClick={(event) => event.stopPropagation()}>
              <h4>Novo Arquivo</h4>
              <input
                autoFocus
                value={newFileName}
                onChange={(event) => setNewFileName(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && submitNewFile()}
                placeholder="specs/plano.md"
              />
              <div className="modal-actions">
                <button type="button" onClick={submitNewFile}>
                  Criar
                </button>
                <button type="button" onClick={() => setNewFileDialogOpen(false)}>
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

        {exportDialogOpen && (
          <ExportClassesModal
            key={exportSession}
            classNames={availableClassNames}
            initialSelected={exportInitial}
            onExport={(names) => {
              setExportDialogOpen(false);
              void exportDocNamesAsXml(names);
            }}
            onClose={() => setExportDialogOpen(false)}
          />
        )}
      </div>
    );
  },
);

export default ConnectionsPanel;
