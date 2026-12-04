import { ChevronDown, ChevronRight, ClipboardList, FilePlus, FileText, Folder, FolderOpen, FolderPlus, Pencil, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { Icon } from "./Icon";
import { useEffect, useMemo, useState } from "react";
import type { SpecFileEntry } from "../platform/types";
import { buildProjectSpecsPrompt, groupSpecs, needsProjectSpecs } from "../utils/specsTree";
import { loadSpecsDirOverride, saveSpecsDirOverride } from "../utils/specsPreference";
import SidebarSection from "./SidebarSection";
import type { LogLevel } from "./OutputPanel";

interface SpecsPanelProps {
  connectionId: string | null;
  namespace: string | null;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onOpenSpec: (path: string, name: string, content: string) => void;
  onSpecDeleted?: (specPath: string) => void;
  onSpecRenamed?: (oldPath: string, newPath: string, newName: string) => void;
  onLog: (message: string, level?: LogLevel) => void;
  /** Opens the agent with this prompt pre-filled (not sent). */
  onGenerateWithAgent?: (prompt: string) => void;
}

type DialogState = { mode: "create" | "rename" | "feature"; target?: SpecFileEntry; value: string } | null;

function SpecsPanel({
  connectionId,
  namespace,
  collapsed,
  onToggleCollapsed,
  onOpenSpec,
  onSpecDeleted,
  onSpecRenamed,
  onLog,
  onGenerateWithAgent,
}: SpecsPanelProps) {
  const [dir, setDir] = useState<string | null>(null);
  const [customDir, setCustomDir] = useState<string | null>(null);
  const [files, setFiles] = useState<SpecFileEntry[]>([]);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    file: SpecFileEntry;
  } | null>(null);
  const [folderMenu, setFolderMenu] = useState<{ x: number; y: number } | null>(null);
  const [projectNeedsSpecs, setProjectNeedsSpecs] = useState(false);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const grouped = useMemo(() => groupSpecs(files), [files]);
  const latestFeature = useMemo(() => {
    let best: { folder: string; at: number } | null = null;
    for (const f of grouped.features) {
      const at = Math.max(...f.files.map((x) => x.modifiedAt));
      if (!best || at > best.at) best = { folder: f.folder, at };
    }
    return best?.folder ?? null;
  }, [grouped]);
  const isFeatureOpen = (folder: string) => toggled[folder] ?? folder === latestFeature;

  const hasElectronAPI = typeof window.electronAPI !== "undefined";

  useEffect(() => {
    if (!hasElectronAPI || !dir) {
      setProjectNeedsSpecs(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const contents = await Promise.all(
          grouped.project.map(async (f) => ({
            relPath: f.relPath,
            content: await window.electronAPI.specs.read(f.path),
          })),
        );
        if (!cancelled) setProjectNeedsSpecs(needsProjectSpecs(contents));
      } catch {
        if (!cancelled) setProjectNeedsSpecs(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hasElectronAPI, dir, grouped]);

  function generateWithAgent() {
    setFolderMenu(null);
    if (namespace) onGenerateWithAgent?.(buildProjectSpecsPrompt(namespace));
  }

  async function loadFiles(connId: string, ns: string, dirOverride: string | null) {
    try {
      const resolved = await window.electronAPI.specs.resolveDir(connId, ns, dirOverride);
      setDir(resolved);
      setFiles(await window.electronAPI.specs.list(resolved));
    } catch (error) {
      onLog(`Erro ao carregar specs: ${(error as Error).message}`, "error");
    }
  }

  useEffect(() => {
    if (!hasElectronAPI || !connectionId || !namespace) {
      setDir(null);
      setFiles([]);
      setCustomDir(null);
      return;
    }
    const override = loadSpecsDirOverride(connectionId, namespace);
    setCustomDir(override);
    void loadFiles(connectionId, namespace, override);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasElectronAPI, connectionId, namespace]);

  useEffect(() => {
    if (!contextMenu && !folderMenu) return;
    const close = () => {
      setContextMenu(null);
      setFolderMenu(null);
    };
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [contextMenu, folderMenu]);

  async function chooseDirectory() {
    if (!connectionId || !namespace) return;
    const chosen = await window.electronAPI.specs.chooseDirectory(dir ?? undefined);
    if (!chosen) return;
    setCustomDir(chosen);
    saveSpecsDirOverride(connectionId, namespace, chosen);
    await loadFiles(connectionId, namespace, chosen);
  }

  async function useDefaultDirectory() {
    if (!connectionId || !namespace) return;
    setCustomDir(null);
    saveSpecsDirOverride(connectionId, namespace, null);
    await loadFiles(connectionId, namespace, null);
  }

  async function openFile(file: SpecFileEntry) {
    try {
      const content = await window.electronAPI.specs.read(file.path);
      onOpenSpec(file.path, file.name, content);
    } catch (error) {
      onLog(`Erro ao abrir ${file.name}: ${(error as Error).message}`, "error");
    }
  }

  async function deleteFile(file: SpecFileEntry) {
    setContextMenu(null);
    if (!window.confirm(`Excluir "${file.name}"? Esta ação não pode ser desfeita.`)) return;
    if (!connectionId || !namespace) return;
    try {
      await window.electronAPI.specs.delete(file.path);
      onLog(`${file.name} excluído.`, "success");
      onSpecDeleted?.(file.path);
      await loadFiles(connectionId, namespace, customDir);
    } catch (error) {
      onLog(`Erro ao excluir ${file.name}: ${(error as Error).message}`, "error");
    }
  }

  function openCreateDialog() {
    setDialog({ mode: "create", value: "" });
  }

  function openFeatureDialog() {
    setDialog({ mode: "feature", value: "" });
  }

  async function applySddTemplate() {
    setFolderMenu(null);
    if (!dir || !connectionId || !namespace) return;
    try {
      await window.electronAPI.specs.seedSddTemplate(dir);
      onLog("Specs gerais criadas em projeto/.", "success");
      await loadFiles(connectionId, namespace, customDir);
    } catch (error) {
      onLog(`Erro ao criar template SDD: ${(error as Error).message}`, "error");
    }
  }

  function openRenameDialog(file: SpecFileEntry) {
    setContextMenu(null);
    setDialog({ mode: "rename", target: file, value: file.name.replace(/\.md$/i, "") });
  }

  async function submitDialog() {
    if (!dialog || !dir || !connectionId || !namespace || !dialog.value.trim()) return;
    const value = dialog.value.trim();
    setDialog(null);
    try {
      if (dialog.mode === "feature") {
        const specPath = await window.electronAPI.specs.createFeature(dir, value);
        onLog(`Funcionalidade "${value}" criada.`, "success");
        await loadFiles(connectionId, namespace, customDir);
        const content = await window.electronAPI.specs.read(specPath);
        onOpenSpec(specPath, specPath.split(/[/\\]/).pop() ?? "spec.md", content);
      } else if (dialog.mode === "create") {
        const filePath = await window.electronAPI.specs.create(dir, value);
        onLog(`${value} criado.`, "success");
        await loadFiles(connectionId, namespace, customDir);
        onOpenSpec(filePath, filePath.split(/[/\\]/).pop() ?? value, "");
      } else if (dialog.target) {
        const newPath = await window.electronAPI.specs.rename(dialog.target.path, value);
        const newName = newPath.split(/[/\\]/).pop() ?? value;
        onLog(`${dialog.target.name} renomeado para ${newName}.`, "success");
        onSpecRenamed?.(dialog.target.path, newPath, newName);
        await loadFiles(connectionId, namespace, customDir);
      }
    } catch (error) {
      onLog(`Erro: ${(error as Error).message}`, "error");
    }
  }

  function renderFile(file: SpecFileEntry, nested: boolean) {
    return (
      <div
        key={file.path}
        className={nested ? "specs-file-row specs-file-row-nested" : "specs-file-row"}
        title={file.relPath}
        onClick={() => void openFile(file)}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setContextMenu({ x: event.clientX, y: event.clientY, file });
        }}
      >
        <span className="specs-file-icon">
          <Icon icon={FileText} />
        </span>
        {file.name}
      </div>
    );
  }

  if (!hasElectronAPI) return null;

  return (
    <SidebarSection
      title="Specs"
      collapsed={collapsed}
      onToggleCollapsed={onToggleCollapsed}
      grow={false}
      actions={
        connectionId && namespace ? (
          <>
            <button
              type="button"
              onClick={() => void chooseDirectory()}
              title={dir ?? "Escolher pasta"}
              aria-label="Escolher pasta"
            >
              <Icon icon={FolderOpen} />
            </button>
            {customDir && (
              <button
                type="button"
                onClick={() => void useDefaultDirectory()}
                title="Usar pasta padrão"
                aria-label="Usar pasta padrão"
              >
                <Icon icon={RotateCcw} />
              </button>
            )}
            <button type="button" onClick={openFeatureDialog} title="Nova funcionalidade" aria-label="Nova funcionalidade">
              <Icon icon={FolderPlus} />
            </button>
            <button type="button" onClick={openCreateDialog} title="Novo arquivo de spec" aria-label="Novo arquivo de spec">
              <Icon icon={FilePlus} />
            </button>
          </>
        ) : undefined
      }
    >
      {!connectionId || !namespace ? (
        <p className="connection-status">Conecte-se a um servidor para usar Specs.</p>
      ) : (
        <div className="specs-panel-body">
          {onGenerateWithAgent && projectNeedsSpecs && (
            <div className="specs-generate-notice connection-status">
              <span>As specs gerais ainda estão vazias. Peça ao agente para ler o projeto e escrevê-las.</span>
              <button type="button" className="ui-btn" onClick={generateWithAgent}>
                <Icon icon={Sparkles} size={14} /> Gerar com o agente
              </button>
            </div>
          )}
          <div
            className="specs-file-list"
            onContextMenu={(event) => {
              event.preventDefault();
              setFolderMenu({ x: event.clientX, y: event.clientY });
            }}
          >
            {files.length === 0 ? (
              <p className="connection-status">Nenhum arquivo .md ainda.</p>
            ) : (
              <>
                <div className="specs-group-heading">Projeto (geral)</div>
                {grouped.project.map((file) => renderFile(file, false))}
                <div className="specs-group-heading">Funcionalidades</div>
                {grouped.features.map((feature) => {
                  const open = isFeatureOpen(feature.folder);
                  return (
                    <div key={feature.folder}>
                      <div
                        className="specs-file-row"
                        title={`funcionalidades/${feature.folder}`}
                        onClick={() => setToggled((t) => ({ ...t, [feature.folder]: !open }))}
                      >
                        <span className="specs-file-icon">
                          <Icon icon={open ? ChevronDown : ChevronRight} size={12} />
                        </span>
                        <span className="specs-file-icon">
                          <Icon icon={Folder} />
                        </span>
                        {feature.label}
                      </div>
                      {open && feature.files.map((file) => renderFile(file, true))}
                    </div>
                  );
                })}
                {grouped.other.length > 0 && (
                  <>
                    <div className="specs-group-heading">Outros</div>
                    {grouped.other.map((file) => renderFile(file, false))}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {contextMenu && (
        <ul className="context-menu" style={{ left: contextMenu.x, top: contextMenu.y }}>
          <li onClick={() => openRenameDialog(contextMenu.file)}><span className="menu-icon"><Icon icon={Pencil} size={14} /></span>Renomear…</li>
          <li onClick={() => void deleteFile(contextMenu.file)}><span className="menu-icon"><Icon icon={Trash2} size={14} /></span>Excluir</li>
        </ul>
      )}

      {folderMenu && (
        <ul className="context-menu" style={{ left: folderMenu.x, top: folderMenu.y }}>
          <li onClick={() => void applySddTemplate()}><span className="menu-icon"><Icon icon={ClipboardList} size={14} /></span>Criar template SDD</li>
          {onGenerateWithAgent && (
            <li onClick={generateWithAgent}><span className="menu-icon"><Icon icon={Sparkles} size={14} /></span>Gerar specs gerais com o agente</li>
          )}
        </ul>
      )}

      {dialog && (
        <div className="modal-overlay" onClick={() => setDialog(null)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <h4>{dialog.mode === "feature" ? "Nova funcionalidade" : dialog.mode === "create" ? "Novo Arquivo de Spec" : "Renomear"}</h4>
            <input
              autoFocus
              value={dialog.value}
              onChange={(event) => setDialog({ ...dialog, value: event.target.value })}
              onKeyDown={(event) => event.key === "Enter" && void submitDialog()}
              placeholder={dialog.mode === "feature" ? "ex: login com SSO" : "plano.md"}
            />
            <div className="modal-actions">
              <button type="button" onClick={() => void submitDialog()}>
                {dialog.mode === "rename" ? "Renomear" : "Criar"}
              </button>
              <button type="button" onClick={() => setDialog(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </SidebarSection>
  );
}

export default SpecsPanel;
