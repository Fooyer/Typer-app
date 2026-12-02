import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bot, Braces, FilePlus, GitCompare, Pencil, PlugZap, Trash2, Upload } from "lucide-react";
import { Icon } from "./Icon";
import {
  buildDocumentTree,
  collectClassFiles,
  docParentPath,
  parentPath,
  rehomeDocName,
  type TreeFile,
  type TreeFolder,
  type TreeNode,
} from "../utils/documentTree";
import { isNoiseDocument } from "../utils/documentFilters";
import { matchesGlob } from "../utils/glob";
import { classSourceToExportXml, combineExportXml } from "../utils/classXmlExport";
import { mapWithConcurrency } from "../utils/concurrency";
import { treeStateKey } from "../utils/treeState";
import { buildRehomePairs, classDocNames, rewriteClassDeclaration } from "../utils/rootDocuments";
import { isCodeDocument } from "../utils/compareRoots";
import FileExplorer, { type FileExplorerHandle } from "./FileExplorer";
import ExportClassesModal from "./ExportClassesModal";
import { useRootDocuments } from "./useRootDocuments";
import type { LogLevel } from "./OutputPanel";

export interface RootExplorerProps {
  connectionId: string;
  namespace: string;
  filter: string;
  showSystemFiles: boolean;
  /** Document of the active editor tab; highlighted when it belongs to this root. */
  activeDocument?: { connectionId: string; namespace: string; docName: string } | null;
  /** Where the context menu and dialogs are rendered (portal), so they stay outside the explorer's
   * own (possibly hidden) container. */
  overlayHost: HTMLElement | null;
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
  onCompareDocument?: (connectionId: string, namespace: string, docName: string) => void;
  onOpenAgent?: (connectionId: string, namespace: string) => void;
  /** Fired each time a document load finishes, whether it worked or not. */
  onLoadSettled?: () => void;
  /** Loading / error state of the root's document list, for the section header. */
  onStatusChange?: (status: { loading: boolean; error: string | null }) => void;
}

export interface RootExplorerHandle {
  /** Reloads the document list, debounced (300 ms) so several background writes coalesce into a
   * single `listDocuments`. Pass `immediate` to skip the debounce (the toolbar's refresh button). */
  refresh: (immediate?: boolean) => void;
  /** Expands, selects and scrolls to a document. False when it is not in the tree. */
  reveal: (docName: string) => boolean;
  collapseAll: () => void;
  /** Opens the multi-class export dialog, pre-selecting the given class names. */
  openExportDialog: (initialDocNames: string[]) => void;
  openNewClassDialog: (prefix?: string) => void;
  openNewFileDialog: (prefix?: string) => void;
  /** Opens the blank-area context menu at the given screen position. */
  openContextMenu: (x: number, y: number) => void;
}

const CLASS_TEMPLATE = (fullName: string) => [
  `Class ${fullName} Extends %RegisteredObject`,
  "{",
  "",
  "}",
  "",
];

const RootExplorer = forwardRef<RootExplorerHandle, RootExplorerProps>(function RootExplorer(
  {
    connectionId,
    namespace,
    filter,
    showSystemFiles,
    activeDocument = null,
    overlayHost,
    onOpenDocument,
    onLog,
    onDocumentDeleted,
    onDocumentRenamed,
    onOpenApiTester,
    onCompareDocument,
    onOpenAgent,
    onLoadSettled,
    onStatusChange,
  },
  ref,
) {
  const {
    documents: allDocuments,
    reload,
    loading,
    error: loadError,
  } = useRootDocuments(connectionId, namespace, onLog, onLoadSettled);
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;
  useEffect(() => {
    onStatusChangeRef.current?.({ loading, error: loadError });
  }, [loading, loadError]);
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
  const [confirmRequest, setConfirmRequest] = useState<{
    message: string;
    confirmLabel?: string;
    onConfirm: () => void;
  } | null>(null);
  const fileExplorerRef = useRef<FileExplorerHandle>(null);
  const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The imperative handle is built once and called long after the render that created it, so it
  // reads the latest `reload` through a ref instead of closing over a stale one.
  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  const availableClassNames = useMemo(() => classDocNames(allDocuments), [allDocuments]);

  const filteredDocuments = useMemo(
    () =>
      allDocuments.filter(
        (doc) => (showSystemFiles || !isNoiseDocument(doc.name)) && matchesGlob(filter, doc.name),
      ),
    [allDocuments, filter, showSystemFiles],
  );

  // Rebuilding the tree is O(documents) and every render that skips this memo (e.g. opening a
  // context menu) would otherwise redo it and hand FileExplorer a brand-new `nodes` array — even
  // though nothing about the file list changed — which in turn forces its own memoized
  // row-flattening to redo its work too. Keyed on filteredDocuments so it only recomputes when the
  // visible document set actually changes.
  const documentTree = useMemo(() => buildDocumentTree(filteredDocuments), [filteredDocuments]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [contextMenu]);

  useEffect(() => {
    return () => {
      if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
    };
  }, []);

  function openExportDialog(initial: string[]) {
    setExportInitial(initial);
    setExportSession((session) => session + 1);
    setExportDialogOpen(true);
  }

  function openNewClassDialog(prefix = "") {
    setNewClassName(prefix);
    setNewClassDialogOpen(true);
  }

  function openNewFileDialog(prefix = "") {
    setNewFileName(prefix);
    setNewFileDialogOpen(true);
  }

  // Everything the handle calls only touches state setters and refs, so building it once is safe.
  useImperativeHandle(
    ref,
    () => ({
      refresh(immediate = false) {
        if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
        if (immediate) {
          refreshDebounceRef.current = null;
          void reloadRef.current();
          return;
        }
        refreshDebounceRef.current = setTimeout(() => {
          refreshDebounceRef.current = null;
          void reloadRef.current();
        }, 300);
      },
      reveal: (docName: string) => fileExplorerRef.current?.revealDocument(docName) ?? false,
      collapseAll: () => fileExplorerRef.current?.collapseAll(),
      openExportDialog,
      openNewClassDialog,
      openNewFileDialog,
      openContextMenu(x: number, y: number) {
        setContextMenu({ x, y, node: null, selectedNodes: [] });
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  async function openDocument(name: string) {
    onLog(`Abrindo ${name}…`);
    try {
      const doc = await window.electronAPI.atelier.getDocument(connectionId, namespace, name);
      onOpenDocument(connectionId, namespace, name, doc.content.join("\n"));
    } catch (error) {
      onLog(`Erro ao abrir ${name}: ${(error as Error).message}`, "error");
    }
  }

  async function submitNewClass() {
    if (!newClassName.trim()) return;
    const fullName = newClassName.trim().replace(/\.cls$/i, "");
    const docName = `${fullName}.cls`;
    setNewClassDialogOpen(false);
    setNewClassName("");
    onLog(`Criando ${docName}…`);
    try {
      const template = CLASS_TEMPLATE(fullName);
      await window.electronAPI.atelier.saveDocument(connectionId, namespace, docName, template);
      onLog(`${docName} criado.`, "success");
      await reload();
      onOpenDocument(connectionId, namespace, docName, template.join("\n"));
    } catch (error) {
      onLog(`Erro ao criar ${docName}: ${(error as Error).message}`, "error");
    }
  }

  /** Unlike classes, a generic document (markdown notes, plain text, …) has no fixed extension or
   * package convention to fill in for the user — they type the whole thing, "/" and all, the same
   * way non-.cls docs are already addressed everywhere else (see splitSegments in
   * documentTree.ts), and this just saves it empty for them to start writing in. */
  async function submitNewFile() {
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
      await window.electronAPI.atelier.saveDocument(connectionId, namespace, docName, [""]);
      onLog(`${docName} criado.`, "success");
      await reload();
      onOpenDocument(connectionId, namespace, docName, "");
    } catch (error) {
      onLog(`Erro ao criar ${docName}: ${(error as Error).message}`, "error");
    }
  }

  function handleNodeContextMenu(node: TreeNode, x: number, y: number, selectedNodes: TreeNode[]) {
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
      const doc = await window.electronAPI.atelier.getDocument(connectionId, namespace, oldDocName);
      const lines = rewriteClassDeclaration(doc.content, oldDocName, newDocName);
      await window.electronAPI.atelier.saveDocument(connectionId, namespace, newDocName, lines);
      const output = await window.electronAPI.atelier.compile(connectionId, namespace, [newDocName]);
      output.forEach((line) => onLog(line, "info"));
      await window.electronAPI.atelier.deleteDocument(connectionId, namespace, oldDocName);
      onDocumentRenamed?.(connectionId, namespace, oldDocName, newDocName);
      onLog(`${oldDocName} renomeado para ${newDocName}.`, "success");
      return true;
    } catch (error) {
      onLog(`Erro ao renomear ${oldDocName}: ${(error as Error).message}`, "error");
      return false;
    }
  }

  /** Renames every file under a moved/renamed folder, then reloads the tree once at the end. */
  async function renameBatch(pairs: { oldDocName: string; newDocName: string }[], label: string) {
    const toRename = pairs.filter((pair) => pair.oldDocName !== pair.newDocName);
    if (toRename.length === 0) return;
    onLog(`Movendo ${label}: ${toRename.length} arquivo(s)…`);
    let okCount = 0;
    for (const { oldDocName, newDocName } of toRename) {
      if (await renameOneDocument(oldDocName, newDocName)) okCount++;
    }
    await reload();
    onLog(
      `${label}: ${okCount}/${toRename.length} arquivo(s) movido(s).`,
      okCount === toRename.length ? "success" : "error",
    );
  }

  async function handleRename(node: TreeNode, newValue: string) {
    if (node.type === "file") {
      const ext = node.name.includes(".") ? node.name.slice(node.name.lastIndexOf(".") + 1) : "";
      let newLeaf = newValue;
      if (ext && !newLeaf.toLowerCase().endsWith(`.${ext.toLowerCase()}`))
        newLeaf = `${newLeaf}.${ext}`;
      const prefix = node.docName.slice(0, node.docName.length - node.name.length);
      const newDocName = `${prefix}${newLeaf}`;
      if (await renameOneDocument(node.docName, newDocName)) await reload();
    } else {
      const parent = parentPath(node.path);
      const newFolderPath = parent ? `${parent}.${newValue}` : newValue;
      await renameBatch(buildRehomePairs(node, node.path, newFolderPath), `pasta "${node.name}"`);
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
    if (source.type === "folder") {
      const newFolderPath = target ? `${target.path}.${source.name}` : source.name;
      if (newFolderPath === source.path) return;
      await renameBatch(
        buildRehomePairs(source, source.path, newFolderPath),
        `pasta "${source.name}"`,
      );
    } else {
      const oldPrefixPath = docParentPath(source.docName);
      const newPrefixPath = target ? target.path : "";
      if (newPrefixPath === oldPrefixPath) return;
      const newDocName = rehomeDocName(source.docName, oldPrefixPath, newPrefixPath);
      if (await renameOneDocument(source.docName, newDocName)) await reload();
    }
  }

  function requestDelete(node: TreeFile) {
    setContextMenu(null);
    setConfirmRequest({
      message: `Excluir "${node.docName}"? Esta ação não pode ser desfeita.`,
      confirmLabel: "Excluir",
      onConfirm: () => {
        setConfirmRequest(null);
        void performDelete(node);
      },
    });
  }

  async function performDelete(node: TreeFile) {
    onLog(`Excluindo ${node.docName}…`);
    try {
      await window.electronAPI.atelier.deleteDocument(connectionId, namespace, node.docName);
      await reload();
      onDocumentDeleted?.(connectionId, namespace, node.docName);
      onLog(`${node.docName} excluído.`, "success");
    } catch (error) {
      onLog(`Erro ao excluir ${node.docName}: ${(error as Error).message}`, "error");
    }
  }

  function openExportDialogForNodes(nodes: TreeNode[]) {
    setContextMenu(null);
    openExportDialog(collectClassFiles(nodes).map((file) => file.docName));
  }

  async function exportDocNamesAsXml(docNames: string[]) {
    if (docNames.length === 0) {
      onLog("Nenhuma classe .cls encontrada na seleção.", "error");
      return;
    }
    onLog(`Exportando ${docNames.length} classe(s) como XML…`);
    try {
      const xmls: string[] = new Array(docNames.length);
      let firstClassName = "";
      await mapWithConcurrency(docNames, 4, async (docName, index) => {
        const doc = await window.electronAPI.atelier.getDocument(connectionId, namespace, docName);
        const { xml, className } = classSourceToExportXml(doc.content);
        xmls[index] = xml;
        if (index === 0) firstClassName = className;
      });
      const combined = docNames.length === 1 ? xmls[0] : combineExportXml(xmls);
      const suggestedName = docNames.length === 1 ? `${firstClassName}.cls.xml` : "Export.xml";
      const savedPath = await window.electronAPI.files.saveText(suggestedName, combined);
      if (savedPath) onLog(`${docNames.length} classe(s) exportada(s) para ${savedPath}.`, "success");
    } catch (error) {
      onLog(`Erro ao exportar: ${(error as Error).message}`, "error");
    }
  }

  const overlays = (
    <>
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
                onOpenAgent(connectionId, namespace);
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
                        onOpenApiTester(connectionId, namespace, file.docName);
                      }}
                    >
                      <span className="menu-icon"><Icon icon={PlugZap} size={14} /></span>Testar Rotas da API…
                    </li>
                  )}
                  {onCompareDocument && isCodeDocument(file.docName) && (
                    <li
                      onClick={() => {
                        setContextMenu(null);
                        onCompareDocument(connectionId, namespace, file.docName);
                      }}
                    >
                      <span className="menu-icon"><Icon icon={GitCompare} size={14} /></span>Comparar com…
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
    </>
  );

  return (
    <>
      <FileExplorer
        ref={fileExplorerRef}
        nodes={documentTree}
        onOpenFile={openDocument}
        onNodeContextMenu={handleNodeContextMenu}
        onRename={handleRename}
        onMove={requestMove}
        treeKey={treeStateKey(connectionId, namespace)}
        filter={filter}
        activeDocName={
          activeDocument &&
          activeDocument.connectionId === connectionId &&
          activeDocument.namespace === namespace
            ? activeDocument.docName
            : null
        }
      />
      {overlayHost ? createPortal(overlays, overlayHost) : null}
    </>
  );
});

export default RootExplorer;
