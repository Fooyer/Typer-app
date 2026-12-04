import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { ConnectionEnvDot } from "./components/EnvTag";
import { computeTabTitles } from "./utils/tabTitles";
import { activeWorkspace, useWorkspaces } from "./utils/workspaces";
import { getConnectionMeta, subscribeConnectionMeta, environmentColor } from "./utils/connectionMeta";
import { confirmDialog } from "./components/ConfirmModal";
import { createSessionSkips, effectiveReadOnly, isProdEnvironment, shouldConfirmProd } from "./utils/prodSafety";
import { Bot, Circle, Database, FileText, GitCompare, Home, Lock, PlugZap, X } from "lucide-react";
import { Icon } from "./components/Icon";
import { PanelBottom, PanelLeft, Repeat } from "lucide-react";
import TitleBarCenter from "./components/TitleBarCenter";
import WorkspaceSwitcher from "./components/WorkspaceSwitcher";
import StatusBar from "./components/StatusBar";
import { resolveStatusContext, type CompileStatus } from "./utils/statusBar";
import { cursorStore } from "./utils/cursorStore";
import {
  back as navBackHistory,
  canBack,
  canForward,
  currentLocation,
  emptyHistory,
  forward as navForwardHistory,
  push as navPush,
  removeDocument as navRemoveDocument,
  type NavHistory,
  type NavLocation,
} from "./utils/navHistory";
import * as monaco from "monaco-editor";
import AgentPanel from "./components/AgentPanel";
import AppLogo from "./components/AppLogo";
import ApiTester from "./components/ApiTester";
import ClassInspector from "./components/ClassInspector";
import StudioInspector from "./components/StudioInspector";
import { computeMemberEdit } from "./utils/udlEdit";
import CodeEditor, { type CodeEditorHandle } from "./components/CodeEditor";
import ConnectionsPanel, {
  type ConnectionsPanelHandle,
  type ServerContextInfo,
} from "./components/ConnectionsPanel";
import MenuBar, { type MenuDef } from "./components/MenuBar";
import { buildMenus, type Command, type MenuLayout } from "./commands/registry";
import { useCommandDispatcher } from "./commands/useCommandDispatcher";
import OutputPanel, { type LogLevel, type LogLine } from "./components/OutputPanel";
import ActivityBar from "./components/ActivityBar";
import SearchPanel from "./components/SearchPanel";
import { nextSidebarState, type ActivityView } from "./utils/activityView";
import CommandPalette from "./components/CommandPalette";
import QuickOpenClassModal from "./components/QuickOpenClassModal";
import RootPickerModal from "./components/RootPickerModal";
import ImportXmlModal, { type ImportXmlFile } from "./components/ImportXmlModal";
import { decideTargetRoot } from "./utils/targetRoot";
import DiffEditorView from "./components/DiffEditorView";
import {
  canCompareDocument,
  compareCandidates,
  diffTabId,
  diffTabTitle,
  isDocumentNotFound,
} from "./utils/compareRoots";
import type { SearchMatch } from "./components/SearchPanel";
import {
  SEARCH_SCOPE_KEY,
  normalizeScope,
  readStoredScope,
  resolveScope,
  rootLabelFor,
  saveStoredScope,
  scopeOptions as buildScopeOptions,
  type ScopeRoot,
  type ScopeValue,
} from "./utils/searchScope";
import SettingsModal from "./components/SettingsModal";
import KeyboardShortcutsModal from "./components/KeyboardShortcutsModal";
import AboutModal from "./components/AboutModal";
import WorkspacesModal from "./components/WorkspacesModal";
import SqlRunner from "./components/SqlRunner";
import StudioDialogModal, { type StudioDialogRequest } from "./components/StudioDialogModal";
import WelcomePanel from "./components/WelcomePanel";
import { applyAppChrome } from "./themes/appearance";
import {
  BUILTIN_THEMES,
  getAllThemes,
  getTheme,
  registerCustomTheme,
  type AppTheme,
} from "./themes/registry";
import type { VSCodeTheme } from "./themes/convert";
import { loadAccentOverride, saveAccentOverride } from "./utils/accentPreference";
import { parseCompileDiagnostics, type Diagnostic } from "./utils/diagnostics";
import { isNoiseDocument } from "./utils/documentFilters";
import { matchesAnyGlob } from "./utils/glob";
import { mapWithConcurrency } from "./utils/concurrency";
import { classSourceToExportXml } from "./utils/classXmlExport";
import { downloadTextFile } from "./utils/download";
import { cycleTabId, moveItem, nextActiveAfterClose, tabIdsToClose, type CloseScope } from "./utils/tabOps";
import {
  createSessionSaver,
  loadSession,
  type SessionState,
  type SessionTab,
} from "./utils/session";
import { loadInspectorOpen, saveInspectorOpen } from "./utils/inspectorPreference";
import {
  clampDockWidth,
  loadAgentDockOpen,
  loadAgentDockRoot,
  saveAgentDockRoot,
  loadAgentDockWidth,
  loadAgentPosition,
  onAgentPositionChange,
  saveAgentDockOpen,
  saveAgentDockWidth,
  type AgentPosition,
} from "./utils/agentDockPreference";
import { loadThemePreference, saveThemePreference } from "./utils/themePreference";
import { setDefinitionNavigator } from "./monaco/classReferenceNavigation";
import type { MemberKind } from "./monaco/definitionTarget";
import { setClassMemberProvider, type ClassMember } from "./monaco/classMembers";
import { setTypeParameterProvider } from "./monaco/typeParameters";
import type { ConnectionProfile, StudioMenu, StudioUserAction, UpdaterStatus } from "./platform/types";

// Read once at module load (before App() ever mounts) so a persisted custom theme is registered
// into themes/registry.ts's in-memory theme list before the component's first render asks for it.
const storedThemePreference = loadThemePreference();
const initialSession = loadSession();
if (
  storedThemePreference?.custom &&
  storedThemePreference.custom.id === storedThemePreference.themeId
) {
  registerCustomTheme(
    monaco,
    storedThemePreference.custom.id,
    storedThemePreference.custom.label,
    storedThemePreference.custom.kind,
    storedThemePreference.custom.vscodeTheme,
  );
}

/** Height the output panel eases down to when collapsed — its header row (tabs + actions) plus a
 * little breathing room below, so the buttons' own bottom padding/border reads as a margin instead
 * of sitting flush against the window edge. A few px taller than `.output-panel-header`'s own
 * rendered height in style.css (padding + the row of small buttons + border-bottom). */
const OUTPUT_COLLAPSED_HEIGHT = 48;
const AGENT_DOCK_BUSY_KEY = "agent-dock";

/** How often to re-check GitHub Releases for a new version, on top of the check on startup. */
const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

interface Tab {
  id: string;
  kind: "code" | "sql" | "api" | "agent" | "spec" | "welcome" | "diff";
  title: string;
  content: string;
  savedContent: string;
  connectionId?: string;
  namespace?: string;
  docName?: string;
  /** Absolute path on local disk — only set for kind "spec" (see SpecsPanel.tsx/electron/specs.ts).
   * Specs are plain local files, not IRIS server documents, so they carry a filesystem path
   * instead of connectionId/namespace/docName driving a save. */
  specPath?: string;
  /** Server says this document can't be edited (deployed class, or source control checkout status)
   * — see applyReadOnlyStatus. Undefined until that async check resolves; treated as editable
   * until then, same as any tab not backed by a server document. */
  readOnly?: boolean;
  readOnlyReason?: string;
  /** Only for kind "diff" (T4.1): `content` is the source root's text (modified side), `original`
   * the other root's. Never saved, never dirty (savedContent === content), not persisted in the session. */
  diff?: { docName: string; original: string };
}

function isDirty(tab: Tab): boolean {
  return tab.content !== tab.savedContent;
}

function guessThemeKind(theme: VSCodeTheme): "dark" | "light" {
  const hex = theme.colors["editor.background"]?.replace("#", "").slice(0, 6);
  if (!hex || hex.length < 6) return "dark";
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 128 ? "light" : "dark";
}

const hasElectronAPI = typeof window.electronAPI !== "undefined";

function App() {
  const [tabs, setTabs] = useState<Tab[]>([
    { id: "tab-welcome", kind: "welcome", title: "Bem-vindo", content: "", savedContent: "" },
  ]);
  const [activeTabId, setActiveTabId] = useState<string | null>("tab-welcome");
  const [pendingCloseId, setPendingCloseId] = useState<string | null>(null);
  const [pendingWindowClose, setPendingWindowClose] = useState(false);
  // Bulk close (others/right/all) waiting for confirmation because some tabs have unsaved changes.
  const [pendingBulkCloseIds, setPendingBulkCloseIds] = useState<string[] | null>(null);
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; tabId: string } | null>(null);
  const tabMenuRef = useRef<HTMLUListElement | null>(null);
  const [dragTabId, setDragTabId] = useState<string | null>(null);
  const [tabDrop, setTabDrop] = useState<{ id: string; after: boolean } | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdaterStatus | null>(null);
  const [diagnostics, setDiagnostics] = useState<Record<string, Diagnostic[]>>({});
  const [panelOpen, setPanelOpen] = useState(initialSession.sidebarOpen);
  const [outputOpen, setOutputOpen] = useState(initialSession.outputOpen);
  const [inspectorOpen, setInspectorOpen] = useState(loadInspectorOpen);
  const [outputResizing, setOutputResizing] = useState(false);
  // Agent docked on the right (Settings > "Posição do agente"). dockRoot is the root resolved when
  // the dock was opened; the panel stays mounted while hidden only if a run is in flight.
  const [agentPosition, setAgentPosition] = useState<AgentPosition>(loadAgentPosition);
  const [dockRoot, setDockRoot] = useState(loadAgentDockRoot);
  const [agentDraft, setAgentDraft] = useState<{
    connectionId: string;
    namespace: string;
    text: string;
    nonce: number;
  } | null>(null);
  const draftFor = (connectionId: string, namespace: string) =>
    agentDraft && agentDraft.connectionId === connectionId && agentDraft.namespace === namespace
      ? { text: agentDraft.text, nonce: agentDraft.nonce }
      : undefined;
  const [agentDockOpen, setAgentDockOpen] = useState(
    () => loadAgentDockOpen() && loadAgentPosition() === "right" && loadAgentDockRoot() !== null,
  );
  const [agentDockWidth, setAgentDockWidth] = useState(loadAgentDockWidth);
  useEffect(() => saveAgentDockRoot(dockRoot), [dockRoot]);
  const [sidebarWidth, setSidebarWidth] = useState(initialSession.sidebarWidth);
  const [outputHeight, setOutputHeight] = useState(initialSession.outputHeight);
  const [logLines, setLogLines] = useState<LogLine[]>([]);
  const [themes, setThemes] = useState<AppTheme[]>(() => getAllThemes());
  const [themeId, setThemeId] = useState(() =>
    storedThemePreference && getTheme(storedThemePreference.themeId)
      ? storedThemePreference.themeId
      : themes[0].id,
  );
  const [accentOverride, setAccentOverride] = useState<string | null>(() => loadAccentOverride());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [workspacesOpen, setWorkspacesOpen] = useState(false);
  const [workspaceMenuRequest, setWorkspaceMenuRequest] = useState(0);
  const [studioMenus, setStudioMenus] = useState<StudioMenu[]>([]);
  const [studioDialog, setStudioDialog] = useState<StudioDialogRequest | null>(null);
  const [quickOpenOpen, setQuickOpenOpen] = useState(false);
  const [rootPicker, setRootPicker] = useState<{ roots: ScopeRoot[]; purpose?: string } | null>(null);
  const rootPickerResolve = useRef<((root: ScopeRoot | null) => void) | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteInitialQuery, setPaletteInitialQuery] = useState("");
  const [serverContext, setServerContext] = useState<ServerContextInfo | null>(null);
  const [compileStatus, setCompileStatus] = useState<CompileStatus | null>(null);
  const [busyAgentTabs, setBusyAgentTabs] = useState<ReadonlySet<string>>(new Set());
  const dockBusy = busyAgentTabs.has(AGENT_DOCK_BUSY_KEY);
  useEffect(() => onAgentPositionChange(setAgentPosition), []);
  // Switching to "tab" closes the dock (kept hidden, not killed, if a run is in flight).
  useEffect(() => {
    if (agentPosition !== "tab") return;
    setAgentDockOpen(false);
    saveAgentDockOpen(false);
    if (!dockBusy) setDockRoot(null);
  }, [agentPosition, dockBusy]);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  useEffect(() => {
    if (!hasElectronAPI) return;
    window.electronAPI.app
      .getVersion()
      .then(setAppVersion)
      .catch(() => setAppVersion(null));
  }, []);
  const [navHistory, setNavHistory] = useState<NavHistory>(emptyHistory);
  const navRef = useRef<NavHistory>(navHistory);
  // True while Back/Forward itself opens a document, so that navigation is not recorded again.
  const navSuppressRef = useRef(false);
  const [activeView, setActiveView] = useState<ActivityView>(initialSession.activeView);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMask, setSearchMask] = useState("");
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchRunning, setSearchRunning] = useState(false);
  const [searchStatus, setSearchStatus] = useState("");
  const [searchResults, setSearchResults] = useState<SearchMatch[]>([]);
  const [searchFocusToken, setSearchFocusToken] = useState(0);
  const [searchScopeRaw, setSearchScopeRaw] = useState<ScopeValue>(() =>
    readStoredScope(SEARCH_SCOPE_KEY),
  );
  const [searchRootCount, setSearchRootCount] = useState(1);
  const searchTokenRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const xmlInputRef = useRef<HTMLInputElement>(null);
  const xmlTargetRef = useRef<{ connectionId: string; namespace: string } | null>(null);
  const [importXml, setImportXml] = useState<{
    connectionId: string;
    namespace: string;
    files: ImportXmlFile[];
  } | null>(null);
  const codeEditorRef = useRef<CodeEditorHandle>(null);
  const connectionsPanelRef = useRef<ConnectionsPanelHandle>(null);
  const nextLogId = useRef(1);
  const nextTabId = useRef(1);
  // Read by the window-close listener below, which is registered once on mount — a ref keeps it
  // seeing the current tabs instead of whatever `tabs` was when the listener was first attached.
  const tabsRef = useRef<Tab[]>(tabs);
  // False until the startup restore of the previous session has finished. The save effect below
  // stays off until then, otherwise the initial (Welcome-only) tab list would overwrite the stored
  // session before it was read back.
  const [sessionReady, setSessionReady] = useState(false);
  const restoreStartedRef = useRef(false);
  const sessionSaverRef = useRef(createSessionSaver(400));

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const isClsCodeTab = activeTab?.kind === "code" && /\.cls$/i.test(activeTab.docName ?? "");
  tabsRef.current = tabs;

  // Display titles (disambiguating suffix + tooltip) for server tabs. Connection names come from the
  // profile list, reloaded when a tab references an unknown connection or the window regains focus.
  const [connectionProfiles, setConnectionProfiles] = useState<ConnectionProfile[]>([]);
  const workspaceState = useWorkspaces();
  useEffect(() => {
    if (!hasElectronAPI) return;
    const load = () => {
      window.electronAPI.connections
        .list()
        .then(setConnectionProfiles)
        .catch(() => {});
    };
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, []);
  const unknownConnection = tabs.some(
    (tab) => tab.connectionId && !connectionProfiles.some((p) => p.id === tab.connectionId),
  );
  useEffect(() => {
    if (!unknownConnection || !hasElectronAPI) return;
    window.electronAPI.connections
      .list()
      .then(setConnectionProfiles)
      .catch(() => {});
  }, [unknownConnection, tabs.length]);
  const tabDisplay = useMemo(() => {
    const roots = activeWorkspace(workspaceState)?.roots ?? [];
    return computeTabTitles(tabs, {
      rootLabel: (connectionId, namespace) =>
        roots.find((r) => r.connectionId === connectionId && r.namespace === namespace)?.label,
      connectionName: (connectionId) => {
        const profile = connectionProfiles.find((p) => p.id === connectionId);
        return profile ? profile.name || `${profile.host}:${profile.port}` : undefined;
      },
    });
  }, [tabs, workspaceState, connectionProfiles]);

  // Scope (current / all / one root) of Quick Open and Find in Files, over the active workspace.
  const scopeRoots = useMemo(() => activeWorkspace(workspaceState)?.roots ?? [], [workspaceState]);
  // T3.6: re-render when connection environments change, and remember per-connection "don't ask again".
  const [, bumpMeta] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribeConnectionMeta(bumpMeta), []);
  const prodSkips = useRef(createSessionSkips()).current;
  const prodMetaFor = (connectionId: string | undefined | null) => {
    const meta = connectionId ? getConnectionMeta(connectionId) : undefined;
    return isProdEnvironment(meta) && meta ? meta : undefined;
  };
  const tabRoOf = (tab: Tab) => effectiveReadOnly(tab, scopeRoots);
  const activeProdMeta = prodMetaFor(activeTab?.connectionId ?? serverContext?.connectionId);
  const prodColor = activeProdMeta ? environmentColor(activeProdMeta) : undefined;
  const scopeLabelOf = useCallback(
    (connectionId: string, namespace: string) =>
      rootLabelFor(connectionId, namespace, scopeRoots, connectionProfiles),
    [scopeRoots, connectionProfiles],
  );
  const searchScope = normalizeScope(searchScopeRaw, scopeRoots);
  const searchScopeOptions = useMemo(
    () => buildScopeOptions(scopeRoots, scopeLabelOf),
    [scopeRoots, scopeLabelOf],
  );

  // Server context for actions that need one (open class, find-in-files, ...). Normally the active
  // tab points at a connection, but the Welcome tab doesn't — there we fall back to whatever server
  // is currently connected in the sidebar (if any), so the welcome page's shortcuts still work.
  function getActiveServerContext(): { connectionId: string; namespace: string } | null {
    if (activeTab?.connectionId && activeTab?.namespace)
      return { connectionId: activeTab.connectionId, namespace: activeTab.namespace };
    return connectionsPanelRef.current?.getActiveContext() ?? null;
  }

  function setNav(next: NavHistory) {
    navRef.current = next;
    setNavHistory(next);
  }

  /** Records `destination`, first recording the document being left so Back returns to it. */
  function recordNav(destination: NavLocation) {
    if (navSuppressRef.current) return;
    let next = navRef.current;
    if (activeTab?.connectionId && activeTab.namespace && activeTab.docName) {
      next = navPush(next, {
        connectionId: activeTab.connectionId,
        namespace: activeTab.namespace,
        docName: activeTab.docName,
        line: cursorStore.get()?.line,
      });
    }
    setNav(navPush(next, destination));
  }

  async function goToLocation(location: NavLocation) {
    const { connectionId, namespace, docName, line } = location;
    const existing = tabsRef.current.find(
      (tab) =>
        tab.connectionId === connectionId && tab.namespace === namespace && tab.docName === docName,
    );
    if (existing) {
      setActiveTabId(existing.id);
      if (line) requestAnimationFrame(() => codeEditorRef.current?.revealLine(existing.id, line));
      return;
    }
    try {
      const doc = await window.electronAPI.atelier.getDocument(connectionId, namespace, docName);
      const id = `doc-${nextTabId.current}`;
      navSuppressRef.current = true;
      try {
        handleOpenDocument(connectionId, namespace, docName, doc.content.join("\n"));
      } finally {
        navSuppressRef.current = false;
      }
      if (line) requestAnimationFrame(() => codeEditorRef.current?.revealLine(id, line));
    } catch (error) {
      appendLog(`Não foi possível abrir "${docName}": ${(error as Error).message}`, "error");
    }
  }

  function navigateBack() {
    const next = navBackHistory(navRef.current);
    const target = currentLocation(next);
    if (next === navRef.current || !target) return;
    setNav(next);
    void goToLocation(target);
  }

  function navigateForward() {
    const next = navForwardHistory(navRef.current);
    const target = currentLocation(next);
    if (next === navRef.current || !target) return;
    setNav(next);
    void goToLocation(target);
  }

  function appendLog(message: string, level: LogLevel = "info") {
    const time = new Date().toLocaleTimeString();
    setLogLines((lines) => [...lines, { id: nextLogId.current++, time, level, message }]);
  }

  /** Re-opens the tabs of the previous session. Documents are refetched from the server (unsaved
   * content is deliberately not restored). A tab that fails is logged and skipped; the others are
   * unaffected. Order and the active tab are preserved when they were restored. */
  async function restoreSession() {
    const saved = initialSession;
    const activeKey = saved.activeIndex;
    const results = await Promise.all(
      saved.tabs.map(async (entry, index): Promise<{ tab: Tab; index: number } | null> => {
        try {
          if (entry.kind === "sql") {
            const id = `sql-${nextTabId.current++}`;
            return {
              index,
              tab: {
                id,
                kind: "sql",
                title: "Consulta SQL",
                content: entry.query,
                savedContent: entry.query,
                connectionId: entry.connectionId,
                namespace: entry.namespace,
              },
            };
          }
          if (entry.kind === "spec") {
            const content = await window.electronAPI.specs.read(entry.path);
            const id = `spec-${nextTabId.current++}`;
            const name = entry.path.split(/[/\\]/).pop() ?? entry.path;
            return {
              index,
              tab: { id, kind: "spec", title: name, content, savedContent: content, specPath: entry.path },
            };
          }
          const doc = await window.electronAPI.atelier.getDocument(
            entry.connectionId,
            entry.namespace,
            entry.docName,
          );
          const content = doc.content.join("\n");
          const id = `doc-${nextTabId.current++}`;
          return {
            index,
            tab: {
              id,
              kind: "code",
              title: entry.docName,
              content,
              savedContent: content,
              connectionId: entry.connectionId,
              namespace: entry.namespace,
              docName: entry.docName,
            },
          };
        } catch (error) {
          const what = entry.kind === "code" ? entry.docName : entry.kind === "spec" ? entry.path : "SQL";
          appendLog(
            `Sessão: não foi possível restaurar "${what}": ${(error as Error).message}`,
            "warn",
          );
          return null;
        }
      }),
    );
    const restored = results.filter((r): r is { tab: Tab; index: number } => r !== null);
    if (restored.length > 0) {
      const restoredTabs = restored.map((r) => r.tab);
      const activeRestored = restored.find((r) => r.index === activeKey)?.tab ?? restoredTabs[restoredTabs.length - 1];
      setTabs((prev) => [...restoredTabs, ...prev.filter((t) => t.id !== "tab-welcome")]);
      // Only take over the selection if the user hasn't navigated away from the Welcome tab meanwhile.
      setActiveTabId((current) => (current === "tab-welcome" ? activeRestored.id : current));
      for (const { tab } of restored) {
        if (tab.kind === "code" && tab.connectionId && tab.namespace && tab.docName)
          applyReadOnlyStatus(tab.id, tab.connectionId, tab.namespace, tab.docName);
      }
    }
  }

  function selectTheme(id: string) {
    setThemeId(id);
    const theme = getTheme(id);
    if (!theme) return;
    applyAppChrome(theme, accentOverride);
    const isBuiltin = BUILTIN_THEMES.some((builtin) => builtin.id === theme.id);
    saveThemePreference({
      themeId: theme.id,
      custom: isBuiltin
        ? undefined
        : { id: theme.id, label: theme.label, kind: theme.kind, vscodeTheme: theme.vscodeTheme },
    });
  }

  // Overrides (or, passing null, clears the override on) the titlebar/logo accent — see
  // themes/appearance.ts's applyAppChrome and SettingsModal's "Cor de destaque" section.
  function selectAccent(color: string | null) {
    setAccentOverride(color);
    saveAccentOverride(color);
    const theme = getTheme(themeId);
    if (theme) applyAppChrome(theme, color);
  }

  // Applies the restored (or default) theme's chrome colors before the first paint, so the app never
  // flashes the CSS file's hardcoded default colors before correcting itself to the saved theme.
  useLayoutEffect(() => {
    const theme = getTheme(themeId);
    if (theme) applyAppChrome(theme, accentOverride);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Consistent with the rest of the app's own modal styling — a native `alert()` would use the
  // OS/browser's dialog chrome, breaking out of the app's theme.
  function showAlert(message: string): Promise<void> {
    return new Promise((resolve) => {
      setStudioDialog({
        kind: "alert",
        message,
        onAnswer: () => {
          setStudioDialog(null);
          resolve();
        },
      });
    });
  }

  // main.ts intercepts the window's close (titlebar button, Alt+F4, OS close alike) and asks here
  // first — see electron/main.ts's "close" listener — so unsaved tabs get the same warning closing
  // a single tab already gets, instead of silently discarding them.
  useEffect(() => {
    if (!hasElectronAPI) return;
    window.electronAPI.windowControls.onCloseRequested(() => {
      const hasUnsaved = tabsRef.current.some(isDirty);
      if (hasUnsaved) setPendingWindowClose(true);
      else void window.electronAPI.windowControls.confirmClose();
    });
  }, []);

  // Checks for updates on startup and every few hours, downloading silently in the background —
  // this just reflects that progress in the titlebar and surfaces the result, so the user only ever
  // has to act once a new version is actually ready (see the update pill below).
  useEffect(() => {
    if (!hasElectronAPI) return;
    const unsubscribe = window.electronAPI.updater.onStatus((status) => {
      setUpdateStatus(status);
      if (status.state === "available")
        appendLog(`Nova versão ${status.version} encontrada, baixando…`, "info");
      if (status.state === "downloaded")
        appendLog(`Atualização ${status.version} pronta. Reinicie para aplicar.`, "success");
      if (status.state === "error")
        appendLog(`Erro ao verificar atualizações: ${status.message}`, "error");
    });
    void window.electronAPI.updater.check();
    const interval = setInterval(() => void window.electronAPI.updater.check(), UPDATE_CHECK_INTERVAL_MS);
    return () => {
      unsubscribe();
      clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function importThemeFile(file: File) {
    let parsed: VSCodeTheme;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      await showAlert("Arquivo de tema inválido: JSON malformado.");
      return;
    }
    if (!parsed.colors || !parsed.tokenColors) {
      await showAlert("Arquivo de tema inválido: faltam os campos 'colors' ou 'tokenColors'.");
      return;
    }

    const theme = registerCustomTheme(
      monaco,
      `custom-${Date.now()}`,
      parsed.name ?? file.name.replace(/\.json$/i, ""),
      guessThemeKind(parsed),
      parsed,
    );
    const updated = getAllThemes();
    setThemes(updated);
    selectTheme(theme.id);
  }

  function handleDocumentDeleted(connectionId: string, namespace: string, docName: string) {
    const tab = tabs.find(
      (t) => t.connectionId === connectionId && t.namespace === namespace && t.docName === docName,
    );
    if (tab) removeTab(tab.id);
    setNav(navRemoveDocument(navRef.current, connectionId, namespace, docName));
  }

  function handleDocumentRenamed(
    connectionId: string,
    namespace: string,
    oldName: string,
    newName: string,
  ) {
    setTabs((prev) =>
      prev.map((t) =>
        t.connectionId === connectionId && t.namespace === namespace && t.docName === oldName
          ? { ...t, docName: newName, title: newName }
          : t,
      ),
    );
  }

  function handleSpecDeleted(specPath: string) {
    const tab = tabs.find((t) => t.kind === "spec" && t.specPath === specPath);
    if (tab) removeTab(tab.id);
  }

  function handleSpecRenamed(oldPath: string, newPath: string, newName: string) {
    setTabs((prev) =>
      prev.map((t) =>
        t.kind === "spec" && t.specPath === oldPath
          ? { ...t, specPath: newPath, title: newName }
          : t,
      ),
    );
  }

  // Fired by AgentPanel after the agent's write actually lands on the server (approved AND saved —
  // not just clicked "approve"). Refreshes the explorer so a newly created class shows up without a
  // manual reload, and — if that document happens to be open in a tab — pulls the fresh content in
  // too, the same way saveAndCompile already reloads after a manual save/compile.
  function handleAgentDocumentSaved(connectionId: string, namespace: string, docName: string) {
    connectionsPanelRef.current?.refreshDocuments(connectionId, namespace);
    const tab = tabsRef.current.find(
      (t) => t.connectionId === connectionId && t.namespace === namespace && t.docName === docName,
    );
    if (!tab) return;
    if (isDirty(tab)) {
      appendLog(
        `${docName} foi alterado no servidor pelo agente, mas a aba aberta tem edições não salvas. Salve ou descarte para ver a versão mais recente.`,
        "info",
      );
      return;
    }
    window.electronAPI.atelier
      .getDocument(connectionId, namespace, docName)
      .then((doc) => {
        const freshContent = doc.content.join("\n");
        setTabs((prev) =>
          prev.map((t) =>
            t.id === tab.id ? { ...t, content: freshContent, savedContent: freshContent } : t,
          ),
        );
        codeEditorRef.current?.setTabContent(tab.id, freshContent);
      })
      .catch((error) => {
        appendLog(`Não foi possível recarregar ${docName}: ${(error as Error).message}`, "error");
      });
  }

  // Fire-and-forget: the tab is created (and shown as editable) immediately with whatever content
  // was already fetched, and flips to read-only a moment later if the server says so — this is a
  // separate round trip (see getDocumentReadOnlyStatus) from the one that fetched the content, so
  // there's no reason to make opening a document wait on it.
  function applyReadOnlyStatus(
    tabId: string,
    connectionId: string,
    namespace: string,
    docName: string,
  ) {
    if (!hasElectronAPI) return;
    window.electronAPI.atelier
      .getDocumentReadOnlyStatus(connectionId, namespace, docName)
      .then((status) => {
        if (!status.readOnly) return;
        setTabs((prev) =>
          prev.map((t) =>
            t.id === tabId ? { ...t, readOnly: true, readOnlyReason: status.reason } : t,
          ),
        );
      })
      .catch(() => {});
  }

  function handleOpenDocument(
    connectionId: string,
    namespace: string,
    name: string,
    content: string,
    line?: number,
    column?: number,
  ) {
    const existing = tabs.find(
      (tab) =>
        tab.connectionId === connectionId && tab.namespace === namespace && tab.docName === name,
    );
    if (existing) {
      recordNav({ connectionId, namespace, docName: name, line });
      setActiveTabId(existing.id);
      if (line) requestAnimationFrame(() => codeEditorRef.current?.revealLine(existing.id, line, column));
      return;
    }
    const id = `doc-${nextTabId.current++}`;
    recordNav({ connectionId, namespace, docName: name, line });
    setTabs((prev) => [
      ...prev,
      {
        id,
        kind: "code",
        title: name,
        content,
        savedContent: content,
        connectionId,
        namespace,
        docName: name,
      },
    ]);
    setActiveTabId(id);
    appendLog(`${name} aberto (${namespace}).`, "success");
    applyReadOnlyStatus(id, connectionId, namespace, name);
    if (line) requestAnimationFrame(() => codeEditorRef.current?.revealLine(id, line, column));
  }

  /** Opens a class by its full name (Quick Open / workspace restore). Go to Definition goes through
   * the definition navigator instead, which also resolves short names and members. */
  async function openClassByName(
    className: string,
    target?: { connectionId: string; namespace: string },
  ) {
    if (!hasElectronAPI) return;
    const context = target ?? getActiveServerContext();
    if (!context?.connectionId || !context.namespace) {
      appendLog(
        `Não é possível abrir "${className}": nenhum servidor conectado. Use Conexões à esquerda para conectar.`,
        "error",
      );
      return;
    }
    const { connectionId, namespace } = context;
    const docName = `${className}.cls`;
    const existing = tabs.find(
      (tab) =>
        tab.connectionId === connectionId && tab.namespace === namespace && tab.docName === docName,
    );
    if (existing) {
      recordNav({ connectionId, namespace, docName });
      setActiveTabId(existing.id);
      return;
    }
    try {
      const doc = await window.electronAPI.atelier.getDocument(connectionId, namespace, docName);
      handleOpenDocument(connectionId, namespace, docName, doc.content.join("\n"));
    } catch (error) {
      appendLog(`Não foi possível abrir "${className}": ${(error as Error).message}`, "error");
    }
  }

  async function openServerDocument(connectionId: string, namespace: string, name: string) {
    const existing = tabs.find(
      (tab) =>
        tab.connectionId === connectionId && tab.namespace === namespace && tab.docName === name,
    );
    if (existing) {
      recordNav({ connectionId, namespace, docName: name });
      setActiveTabId(existing.id);
      return;
    }
    try {
      const doc = await window.electronAPI.atelier.getDocument(connectionId, namespace, name);
      handleOpenDocument(connectionId, namespace, name, doc.content.join("\n"));
    } catch (error) {
      appendLog(`Não foi possível abrir "${name}": ${(error as Error).message}`, "error");
    }
  }

  async function openSearchResult({ connectionId, namespace, docName, line }: SearchMatch) {
    const existing = tabs.find(
      (tab) =>
        tab.connectionId === connectionId && tab.namespace === namespace && tab.docName === docName,
    );
    if (existing) {
      recordNav({ connectionId, namespace, docName, line });
      setActiveTabId(existing.id);
      requestAnimationFrame(() => codeEditorRef.current?.revealLine(existing.id, line));
      return;
    }
    try {
      const doc = await window.electronAPI.atelier.getDocument(connectionId, namespace, docName);
      const id = `doc-${nextTabId.current++}`;
      const content = doc.content.join("\n");
      recordNav({ connectionId, namespace, docName, line });
      setTabs((prev) => [
        ...prev,
        {
          id,
          kind: "code",
          title: docName,
          content,
          savedContent: content,
          connectionId,
          namespace,
          docName,
        },
      ]);
      setActiveTabId(id);
      requestAnimationFrame(() => codeEditorRef.current?.revealLine(id, line));
      applyReadOnlyStatus(id, connectionId, namespace, docName);
    } catch (error) {
      appendLog(`Não foi possível abrir "${docName}": ${(error as Error).message}`, "error");
    }
  }

  const DEFAULT_SEARCH_MASK = "*.cls,*.int";
  type RawMatch = Pick<SearchMatch, "docName" | "line" | "text">;

  // Tries IRIS's server-side full-text search first (Atelier API v2, IRIS 2023.1+): one request,
  // IRIS greps on its end and returns only matches. Servers older than v2 (or with the route
  // disabled) throw — see searchInFiles's doc comment — and we fall back to the slower path below.
  async function runFindInFilesViaServer(
    connectionId: string,
    namespace: string,
    query: string,
    mask: string,
    token: number,
  ): Promise<RawMatch[] | null> {
    const documents = mask.trim() || DEFAULT_SEARCH_MASK;
    const results = await window.electronAPI.atelier.searchInFiles(
      connectionId,
      namespace,
      query,
      documents,
    );
    if (searchTokenRef.current !== token) return null;
    const matches: RawMatch[] = [];
    for (const entry of results) {
      // An explicit mask means the user chose exactly where to search — don't second-guess it by
      // hiding ENS/CSPX noise on top; only apply that default-noise filter when they didn't ask.
      if (!mask.trim() && isNoiseDocument(entry.doc)) continue;
      for (const match of entry.matches) {
        if (searchCaseSensitive && !match.text.includes(query)) continue;
        matches.push({ docName: entry.doc, line: match.line, text: match.text });
      }
    }
    return matches;
  }

  // Mirrors Studio's Ctrl+Shift+F "Find in Files" on servers without the v2 search route:
  // downloads every document in the active connection/namespace and greps their lines client-side.
  // Concurrency is capped (see mapWithConcurrency) because hammering IRIS with one
  // unauthenticated-per-request burst can exhaust its session pool.
  async function runFindInFilesByDownload(
    connectionId: string,
    namespace: string,
    query: string,
    mask: string,
    token: number,
  ): Promise<RawMatch[] | null> {
    setSearchStatus(`Listando arquivos em ${namespace}…`);
    const docs = await window.electronAPI.atelier.listDocuments(connectionId, namespace);
    if (searchTokenRef.current !== token) return null;
    const targets = docs.filter((doc) =>
      mask.trim() ? matchesAnyGlob(mask, doc.name) : !isNoiseDocument(doc.name),
    );
    setSearchStatus(`Pesquisando "${query}" em ${targets.length} arquivo(s)…`);
    const needle = searchCaseSensitive ? query : query.toLowerCase();
    const matches: RawMatch[] = [];
    let scanned = 0;
    await mapWithConcurrency(targets, 6, async (doc) => {
      if (searchTokenRef.current !== token) return;
      try {
        const document = await window.electronAPI.atelier.getDocument(
          connectionId,
          namespace,
          doc.name,
        );
        document.content.forEach((lineText, index) => {
          const haystack = searchCaseSensitive ? lineText : lineText.toLowerCase();
          if (haystack.includes(needle))
            matches.push({ docName: doc.name, line: index + 1, text: lineText });
        });
      } catch {
        // skip unreadable docs rather than aborting the whole search
      } finally {
        scanned++;
        if (searchTokenRef.current === token) {
          setSearchStatus(`Pesquisando "${query}"… ${scanned}/${targets.length} arquivo(s)`);
        }
      }
    });
    if (searchTokenRef.current !== token) return null;
    return matches;
  }

  /** Searches one root: server-side first, then the per-file download fallback. Null = cancelled. */
  async function searchOneRoot(
    connectionId: string,
    namespace: string,
    query: string,
    mask: string,
    token: number,
  ): Promise<RawMatch[] | null> {
    let matches: RawMatch[] | null = null;
    try {
      matches = await runFindInFilesViaServer(connectionId, namespace, query, mask, token);
    } catch (serverSearchError) {
      if (searchTokenRef.current !== token) return null;
      appendLog(
        `Busca server-side (v2/action/search) indisponível: ${(serverSearchError as Error).message}. Usando download por arquivo.`,
        "info",
      );
    }
    if (searchTokenRef.current !== token) return null;
    if (!matches) matches = await runFindInFilesByDownload(connectionId, namespace, query, mask, token);
    return matches;
  }

  async function runFindInFiles() {
    if (!hasElectronAPI) return;
    const targets = resolveScope(searchScope, scopeRoots, getActiveServerContext(), scopeLabelOf);
    if (targets.length === 0) {
      setSearchStatus("Conecte-se a um servidor para pesquisar em todos os arquivos.");
      return;
    }
    const query = searchQuery.trim();
    if (!query) return;
    const token = ++searchTokenRef.current;
    setSearchRunning(true);
    setSearchResults([]);
    setSearchRootCount(targets.length);
    const mask = searchMask;
    try {
      const all: SearchMatch[] = [];
      const failed: string[] = [];
      for (const target of targets) {
        const { connectionId, namespace, label } = target;
        setSearchStatus(`Pesquisando "${query}" em ${label}…`);
        let found: RawMatch[] | null;
        try {
          found = await searchOneRoot(connectionId, namespace, query, mask, token);
        } catch (error) {
          if (searchTokenRef.current !== token) return;
          if (targets.length === 1) throw error;
          appendLog(`Erro na pesquisa em ${label}: ${(error as Error).message}`, "error");
          failed.push(label);
          continue;
        }
        if (!found || searchTokenRef.current !== token) return;
        found.sort((a, b) => a.docName.localeCompare(b.docName) || a.line - b.line);
        for (const m of found) all.push({ ...m, connectionId, namespace, rootLabel: label });
      }
      setSearchResults(all);
      const fileCount = new Set(all.map((m) => `${m.connectionId}|${m.namespace}|${m.docName}`)).size;
      const base = all.length
        ? `${all.length} ocorrência(s) em ${fileCount} arquivo(s).`
        : "Nenhuma ocorrência encontrada.";
      setSearchStatus(failed.length ? `${base} Falha em: ${failed.join(", ")}.` : base);
    } catch (error) {
      if (searchTokenRef.current === token)
        setSearchStatus(`Erro na pesquisa: ${(error as Error).message}`);
    } finally {
      if (searchTokenRef.current === token) setSearchRunning(false);
    }
  }

  // Bumping the token makes every pending checkpoint in runFindInFilesViaServer/ByDownload bail out
  // on its next await instead of applying stale results — see the `searchTokenRef.current !== token`
  // guards throughout both. Requests already in flight (up to 6, for the download path) still finish
  // over the wire, but nothing further is dispatched and nothing they return gets shown.
  function cancelSearch() {
    searchTokenRef.current++;
    setSearchRunning(false);
    setSearchStatus("Pesquisa cancelada.");
  }

  /** Reveals a tab's document in the Explorer tree (defaults to the active tab). Opens the sidebar
   * first when it is closed. Only works for the connection/namespace the Explorer currently shows. */
  function revealTabInExplorer(tabId: string | null = activeTabId) {
    const tab = tabsRef.current.find((t) => t.id === tabId);
    if (!tab?.connectionId || !tab.namespace || !tab.docName) {
      appendLog("Revelar no explorador: a aba não é um documento do servidor.", "warn");
      return;
    }
    const { connectionId, namespace, docName } = tab;
    const attempt = () => {
      const revealed = connectionsPanelRef.current?.revealDocument(connectionId, namespace, docName);
      if (!revealed) {
        appendLog(
          `Revelar no explorador: ${docName} não está na conexão/namespace exibidos (${namespace}). Selecione-os no explorador.`,
          "warn",
        );
      }
    };
    if (panelOpen) attempt();
    else {
      setPanelOpen(true);
      setTimeout(attempt, 150);
    }
  }

  /** Activity bar click: toggles the sidebar on the active view, or switches view and opens it. */
  function selectActivityView(view: ActivityView) {
    const next = nextSidebarState({ view: activeView, open: panelOpen }, view);
    setActiveView(next.view);
    setPanelOpen(next.open);
  }

  /** Always shows the view (never toggles) — used by the keyboard commands. */
  function showActivityView(view: ActivityView) {
    setActiveView(view);
    setPanelOpen(true);
  }

  function openFindInFiles() {
    showActivityView("search");
    setSearchFocusToken((token) => token + 1);
  }

  // Handles the response of a server custom-menu action (0-7), mirroring vscode-objectscript's
  // processUserAction switch. Only codes 1/2/6/7 produce a user answer that must be reported back
  // to the server via invokeStudioAfterUserAction; the server may then chain another action.
  async function processStudioAction(
    connectionId: string,
    namespace: string,
    docName: string,
    menuType: number,
    actionId: string,
    result: StudioUserAction,
  ) {
    appendLog(`[studio] resultado bruto: ${JSON.stringify(result)}`, "info");
    switch (result.action) {
      case 1: {
        const answer = await new Promise<string>((resolve) => {
          setStudioDialog({
            kind: "confirm",
            message: result.target,
            onAnswer: (ans) => {
              setStudioDialog(null);
              resolve(ans);
            },
          });
        });
        const after = await window.electronAPI.atelier.invokeStudioAfterUserAction(
          connectionId,
          namespace,
          menuType,
          actionId,
          docName,
          answer,
          "",
        );
        if (after)
          await processStudioAction(connectionId, namespace, docName, menuType, actionId, after);
        return;
      }
      case 2: {
        // Opened in an Electron window we control (not an external OS browser), so the CSP page's
        // own `postMessage({ result: "done" })` can report completion back — see studioCspWindow.ts.
        let answer: "1" | "2" = "2";
        try {
          const tokenResult = await window.electronAPI.atelier.query(
            connectionId,
            namespace,
            "SELECT %Atelier_v1_Utils.General_GetCSPToken(?) AS Token",
            [result.target],
          );
          const token = (tokenResult.rows[0] as Record<string, unknown> | undefined)?.Token;
          const profile = (await window.electronAPI.connections.list()).find(
            (p) => p.id === connectionId,
          );
          if (profile && token) {
            const protocol = profile.https ? "https" : "http";
            const base = `${protocol}://${profile.host}:${profile.port}${profile.pathPrefix ?? ""}`;
            const separator = result.target.includes("?") ? "&" : "?";
            const url = `${base}${result.target}${separator}CSPCHD=${encodeURIComponent(String(token))}&CSPSHARE=1&Namespace=${encodeURIComponent(namespace)}`;
            answer = await window.electronAPI.studio.openCspAction(url);
          }
        } catch (error) {
          appendLog(`Erro ao abrir página do servidor: ${(error as Error).message}`, "error");
        }
        const after = await window.electronAPI.atelier.invokeStudioAfterUserAction(
          connectionId,
          namespace,
          menuType,
          actionId,
          docName,
          answer,
          "",
        );
        if (after)
          await processStudioAction(connectionId, namespace, docName, menuType, actionId, after);
        return;
      }
      case 3: {
        if (/^(https?|ftp):\/\//i.test(result.target)) {
          if (hasElectronAPI) await window.electronAPI.shell.openExternal(result.target);
          else window.open(result.target, "_blank");
        } else
          appendLog(
            `Ação do servidor pediu para executar "${result.target}", não suportado neste cliente.`,
            "error",
          );
        return;
      }
      case 4: {
        codeEditorRef.current?.insertTextAtCursor(result.target);
        return;
      }
      case 5: {
        const items = result.target
          .split(",")
          .map((item) => item.trim().split(":")[0])
          .filter(Boolean);
        for (const name of items) await openServerDocument(connectionId, namespace, name);
        return;
      }
      case 6: {
        await new Promise<void>((resolve) => {
          setStudioDialog({
            kind: "alert",
            message: result.target,
            onAnswer: () => {
              setStudioDialog(null);
              resolve();
            },
          });
        });
        const after = await window.electronAPI.atelier.invokeStudioAfterUserAction(
          connectionId,
          namespace,
          menuType,
          actionId,
          docName,
          "1",
          "",
        );
        if (after)
          await processStudioAction(connectionId, namespace, docName, menuType, actionId, after);
        return;
      }
      case 7: {
        const answer = await new Promise<{ answer: string; msg?: string }>((resolve) => {
          setStudioDialog({
            kind: "prompt",
            message: result.target,
            onAnswer: (ans, msg) => {
              setStudioDialog(null);
              resolve({ answer: ans, msg });
            },
          });
        });
        const after = await window.electronAPI.atelier.invokeStudioAfterUserAction(
          connectionId,
          namespace,
          menuType,
          actionId,
          docName,
          answer.answer,
          answer.msg ?? result.message ?? "",
        );
        if (after)
          await processStudioAction(connectionId, namespace, docName, menuType, actionId, after);
        return;
      }
      default:
        return;
    }
  }

  // A completed action (e.g. logging in) can change which menu items the server considers enabled,
  // so refetch once the whole action chain settles — but only once per click, not per recursive
  // AfterUserAction round trip, so a multi-step action doesn't hammer the server with repeat queries.
  async function refreshStudioMenus() {
    const connectionId = activeTab?.connectionId;
    const namespace = activeTab?.namespace;
    const docName = activeTab?.docName;
    if (!hasElectronAPI || !connectionId || !namespace || !docName) return;
    try {
      const enabled = await window.electronAPI.atelier.isStudioExtensionEnabled(
        connectionId,
        namespace,
      );
      if (!enabled) return;
      const menus = await window.electronAPI.atelier.getStudioMenus(
        connectionId,
        namespace,
        "main",
        docName,
      );
      setStudioMenus(menus);
      const summary = menus
        .map(
          (menu) =>
            `${menu.name}: [${menu.items.map((item) => `${item.name}=${item.enabled}`).join(", ")}]`,
        )
        .join(" | ");
      appendLog(`[studio] menus atualizados -> ${summary}`, "info");
    } catch {
      // keep whatever menu state was already loaded rather than clearing it on a transient error
    }
  }

  async function runStudioAction(actionId: string) {
    if (!hasElectronAPI || !activeTab?.connectionId || !activeTab.namespace || !activeTab.docName)
      return;
    const { connectionId, namespace, docName } = activeTab;
    const menuType = 0;
    const selectedText = codeEditorRef.current?.getSelectedText() ?? "";
    try {
      const result = await window.electronAPI.atelier.invokeStudioUserAction(
        connectionId,
        namespace,
        menuType,
        actionId,
        docName,
        selectedText,
      );
      if (result)
        await processStudioAction(connectionId, namespace, docName, menuType, actionId, result);
    } catch (error) {
      appendLog(`Erro ao executar ação do servidor: ${(error as Error).message}`, "error");
    } finally {
      await refreshStudioMenus();
    }
  }

  /** Root for SQL/Agent actions: the active tab's, the only workspace root, or the one the user picks
   * in the quick picker. Resolves to null when there is no root at all and to undefined when the
   * user cancels the picker (Esc). */
  async function pickTargetRoot(
    purpose?: string,
  ): Promise<{ connectionId: string; namespace: string } | null | undefined> {
    const decision = decideTargetRoot(activeTab, scopeRoots);
    if (decision.kind === "use") return decision;
    if (decision.kind === "none") return null;
    return new Promise((resolve) => {
      rootPickerResolve.current = (root) =>
        resolve(root ? { connectionId: root.connectionId, namespace: root.namespace } : undefined);
      setRootPicker({ roots: decision.roots, purpose });
    });
  }

  function settleRootPicker(root: ScopeRoot | null) {
    rootPickerResolve.current?.(root);
    rootPickerResolve.current = null;
    setRootPicker(null);
  }

  /** "Comparar com…": asks for another root, fetches the same document there and opens a read-only
   * diff tab (other root on the left, `source.content` on the right). */
  async function compareDocumentWithRoot(source: {
    connectionId: string;
    namespace: string;
    docName: string;
    /** Buffer to compare (a tab's current text, even if dirty); fetched from the source root if omitted. */
    content?: string;
  }) {
    if (!canCompareDocument(source, scopeRoots)) {
      appendLog("Comparar com…: é preciso um documento de código e ao menos duas raízes no workspace.", "warn");
      return;
    }
    const candidates = compareCandidates(scopeRoots, source);
    const other =
      candidates.length === 1
        ? candidates[0]
        : await new Promise<ScopeRoot | null>((resolve) => {
            rootPickerResolve.current = resolve;
            setRootPicker({ roots: candidates, purpose: "comparar" });
          });
    if (!other) return;
    const otherLabel = scopeLabelOf(other.connectionId, other.namespace);
    let original: string;
    try {
      const doc = await window.electronAPI.atelier.getDocument(other.connectionId, other.namespace, source.docName);
      original = doc.content.join("\n");
    } catch (error) {
      const message = isDocumentNotFound(error)
        ? `${source.docName} não existe em ${otherLabel}; nada para comparar.`
        : `Não foi possível ler ${source.docName} de ${otherLabel}: ${(error as Error)?.message ?? error}`;
      appendLog(message, isDocumentNotFound(error) ? "warn" : "error");
      void showAlert(message);
      return;
    }
    let modified = source.content;
    if (modified === undefined) {
      try {
        const doc = await window.electronAPI.atelier.getDocument(source.connectionId, source.namespace, source.docName);
        modified = doc.content.join("\n");
      } catch (error) {
        appendLog(`Não foi possível ler ${source.docName}: ${(error as Error)?.message ?? error}`, "error");
        return;
      }
    }
    const id = diffTabId(source.docName, source, other);
    const tab: Tab = {
      id,
      kind: "diff",
      title: diffTabTitle(source.docName, otherLabel),
      content: modified,
      savedContent: modified,
      diff: { docName: source.docName, original },
    };
    setTabs((prev) => (prev.some((t) => t.id === id) ? prev.map((t) => (t.id === id ? tab : t)) : [...prev, tab]));
    setActiveTabId(id);
  }

  /** Opens a change proposed by the agent as a read-only diff tab (server text on the left, proposal
   * on the right). The id is derived from the root, document and both texts, so re-clicking the same
   * change focuses the existing tab. */
  function openAgentChange(
    root: { connectionId: string; namespace: string },
    change: { docName: string; original: string; modified: string; title?: string },
  ) {
    const hash = (text: string) => {
      let h = 5381;
      for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
      return h.toString(36);
    };
    const id = `diff:agent:${root.connectionId}|${root.namespace}|${change.docName}|${hash(change.original)}|${hash(change.modified)}`;
    const tab: Tab = {
      id,
      kind: "diff",
      title: change.title ?? `${change.docName} (agente)`,
      content: change.modified,
      savedContent: change.modified,
      diff: { docName: change.docName, original: change.original },
    };
    setTabs((prev) => (prev.some((t) => t.id === id) ? prev : [...prev, tab]));
    setActiveTabId(id);
  }

  function compareTabWithRoot(tab: Tab) {
    if (tab.kind !== "code" || !tab.connectionId || !tab.namespace || !tab.docName) return;
    void compareDocumentWithRoot({
      connectionId: tab.connectionId,
      namespace: tab.namespace,
      docName: tab.docName,
      content: tab.content,
    });
  }

  async function openSqlFromCommand() {
    const root = await pickTargetRoot("a consulta SQL");
    if (root === undefined) return;
    openSqlTab(root ?? undefined);
  }

  async function openAgentFromCommand() {
    const root = await pickTargetRoot("o agente");
    if (root === undefined) return;
    if (!root) {
      appendLog("Nenhuma raiz no workspace ativo para abrir o agente.", "warn");
      return;
    }
    openAgent(root.connectionId, root.namespace);
  }

  function openAgentWithDraft(connectionId: string, namespace: string, text: string) {
    setAgentDraft({ connectionId, namespace, text, nonce: Date.now() });
    openAgent(connectionId, namespace);
  }

  function openAgent(connectionId: string, namespace: string) {
    if (agentPosition === "right") openAgentDock(connectionId, namespace);
    else openAgentTab(connectionId, namespace);
  }

  function openAgentDock(connectionId: string, namespace: string) {
    // Never swap the root under a running agent: just show the dock again.
    if (!dockBusy) setDockRoot({ connectionId, namespace });
    setAgentDockOpen(true);
    saveAgentDockOpen(true);
  }

  function closeAgentDock() {
    setAgentDockOpen(false);
    saveAgentDockOpen(false);
    if (!dockBusy) setDockRoot(null);
  }

  function toggleAgentDock() {
    if (agentDockOpen) {
      closeAgentDock();
      return;
    }
    if (dockRoot) {
      setAgentDockOpen(true);
      saveAgentDockOpen(true);
      return;
    }
    void openAgentFromCommand();
  }

  function startDockResize(event: React.MouseEvent) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = agentDockWidth;
    let latest = startWidth;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    function onMove(moveEvent: MouseEvent) {
      latest = clampDockWidth(startWidth - (moveEvent.clientX - startX));
      setAgentDockWidth(latest);
    }
    function onUp() {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      saveAgentDockWidth(latest);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function openSqlTab(root?: { connectionId: string; namespace: string }) {
    const existing = tabs.find(
      (tab) =>
        tab.kind === "sql" &&
        (!root || (tab.connectionId === root.connectionId && tab.namespace === root.namespace)),
    );
    if (existing) {
      setActiveTabId(existing.id);
      return;
    }
    const id = `sql-${nextTabId.current++}`;
    setTabs((prev) => [
      ...prev,
      {
        id,
        kind: "sql",
        title: "Consulta SQL",
        content: "",
        savedContent: "",
        connectionId: root?.connectionId,
        namespace: root?.namespace,
      },
    ]);
    setActiveTabId(id);
  }

  // The "api" tab's content isn't editable — it just pins the class UDL text (as of when the tab
  // was opened) so ApiTester can parse its XData UrlMap without a second server round trip.
  function openApiTab(connectionId: string, namespace: string, docName: string, content: string) {
    const existing = tabs.find(
      (tab) =>
        tab.kind === "api" &&
        tab.connectionId === connectionId &&
        tab.namespace === namespace &&
        tab.docName === docName,
    );
    if (existing) {
      setActiveTabId(existing.id);
      return;
    }
    const id = `api-${nextTabId.current++}`;
    const title = docName.replace(/\.cls$/i, "");
    setTabs((prev) => [
      ...prev,
      { id, kind: "api", title, content, savedContent: content, connectionId, namespace, docName },
    ]);
    setActiveTabId(id);
  }

  function openAgentTab(connectionId: string, namespace: string) {
    const existing = tabs.find(
      (tab) =>
        tab.kind === "agent" && tab.connectionId === connectionId && tab.namespace === namespace,
    );
    if (existing) {
      setActiveTabId(existing.id);
      return;
    }
    const id = `agent-${nextTabId.current++}`;
    setTabs((prev) => [
      ...prev,
      {
        id,
        kind: "agent",
        title: `Agente: ${namespace}`,
        content: "",
        savedContent: "",
        connectionId,
        namespace,
      },
    ]);
    setActiveTabId(id);
  }

  /** Shows the Studio-style Inspector in the sidebar (it follows the active .cls tab). */
  function openStudioInspector() {
    showActivityView("inspector");
  }

  function openSpecTab(specPath: string, name: string, content: string) {
    const existing = tabs.find((tab) => tab.kind === "spec" && tab.specPath === specPath);
    if (existing) {
      setActiveTabId(existing.id);
      return;
    }
    const id = `spec-${nextTabId.current++}`;
    setTabs((prev) => [
      ...prev,
      { id, kind: "spec", title: name, content, savedContent: content, specPath },
    ]);
    setActiveTabId(id);
  }

  async function saveSpecFile() {
    const tab = activeTab;
    if (!tab || tab.kind !== "spec" || !tab.specPath) return;
    try {
      await window.electronAPI.specs.write(tab.specPath, tab.content);
      setTabs((prev) => prev.map((t) => (t.id === tab.id ? { ...t, savedContent: t.content } : t)));
      appendLog(`${tab.title} salvo.`, "success");
    } catch (error) {
      appendLog(`Erro ao salvar ${tab.title}: ${(error as Error).message}`, "error");
    }
  }

  function saveActiveTab() {
    if (activeTab?.kind === "spec") void saveSpecFile();
    else void saveAndCompile();
  }

  function openApiTesterForActiveTab() {
    if (
      !activeTab ||
      activeTab.kind !== "code" ||
      !activeTab.connectionId ||
      !activeTab.namespace ||
      !activeTab.docName
    )
      return;
    // Uses the last-saved/compiled source, not the possibly-unsaved editor content — the tester
    // calls the live deployed endpoint, so its route list should match what the server actually runs.
    openApiTab(
      activeTab.connectionId,
      activeTab.namespace,
      activeTab.docName,
      activeTab.savedContent,
    );
  }

  async function openApiTesterForDocument(
    connectionId: string,
    namespace: string,
    docName: string,
  ) {
    try {
      const doc = await window.electronAPI.atelier.getDocument(connectionId, namespace, docName);
      openApiTab(connectionId, namespace, docName, doc.content.join("\n"));
    } catch (error) {
      appendLog(`Não foi possível abrir "${docName}": ${(error as Error).message}`, "error");
    }
  }

  function updateTabContent(tabId: string, content: string) {
    setTabs((prev) => prev.map((tab) => (tab.id === tabId ? { ...tab, content } : tab)));
  }

  function removeTab(tabId: string) {
    setTabs((prev) => {
      const index = prev.findIndex((tab) => tab.id === tabId);
      const next = prev.filter((tab) => tab.id !== tabId);
      if (activeTabId === tabId) {
        const fallback = next[Math.min(index, next.length - 1)];
        setActiveTabId(fallback ? fallback.id : null);
      }
      return next;
    });
    setDiagnostics((prev) => {
      if (!(tabId in prev)) return prev;
      const { [tabId]: _removed, ...rest } = prev;
      return rest;
    });
  }

  function closeTab(tabId: string) {
    const tab = tabs.find((t) => t.id === tabId);
    if (tab && isDirty(tab)) {
      setPendingCloseId(tabId);
      return;
    }
    removeTab(tabId);
  }

  function removeTabs(ids: string[]) {
    if (ids.length === 0) return;
    const closed = new Set(ids);
    setActiveTabId(nextActiveAfterClose(tabsRef.current, ids, activeTabId));
    setTabs((prev) => prev.filter((tab) => !closed.has(tab.id)));
    setDiagnostics((prev) => {
      const next = Object.fromEntries(Object.entries(prev).filter(([id]) => !closed.has(id)));
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
  }

  /** Closes several tabs; asks once when any of them has unsaved changes. */
  function closeTabs(scope: CloseScope, targetId: string) {
    const ids = tabIdsToClose(tabsRef.current, targetId, scope);
    if (ids.length === 0) return;
    const closing = new Set(ids);
    if (tabsRef.current.some((tab) => closing.has(tab.id) && isDirty(tab))) {
      setPendingBulkCloseIds(ids);
      return;
    }
    removeTabs(ids);
  }

  function handleTabDrop(targetId: string, after: boolean) {
    const current = tabsRef.current;
    const from = current.findIndex((t) => t.id === dragTabId);
    const target = current.findIndex((t) => t.id === targetId);
    setDragTabId(null);
    setTabDrop(null);
    if (from < 0 || target < 0) return;
    const insertAt = target + (after ? 1 : 0);
    const to = insertAt > from ? insertAt - 1 : insertAt;
    if (to === from) return;
    setTabs((prev) => moveItem(prev, from, to));
  }

  /** "Importar XML…": resolves the target root, applies read-only / prod guards, then opens the file picker. */
  async function startImportXml() {
    const target = await pickTargetRoot("importar XML");
    if (target === undefined) return;
    if (target === null) {
      await showAlert("Nenhuma raiz disponível para importar XML. Abra uma conexão primeiro.");
      return;
    }
    const { connectionId, namespace } = target;
    const ro = effectiveReadOnly({ connectionId, namespace }, scopeRoots);
    if (ro.readOnly) {
      await showAlert(`Não é possível importar XML em ${namespace}: ${ro.reason ?? "raiz somente leitura."}`);
      return;
    }
    if (shouldConfirmProd(getConnectionMeta(connectionId), connectionId, prodSkips)) {
      const answer = await confirmDialog({
        title: "Importar XML em PRODUÇÃO?",
        details: [scopeLabelOf(connectionId, namespace), "Documentos existentes serão sobrescritos e compilados."],
        confirmLabel: "Continuar",
        allowSkip: true,
      });
      if (!answer.confirmed) return;
      if (answer.skipSession) prodSkips.skip(connectionId);
    }
    xmlTargetRef.current = target;
    xmlInputRef.current?.click();
  }

  async function handleXmlFilesPicked(list: FileList | null) {
    const target = xmlTargetRef.current;
    xmlTargetRef.current = null;
    if (!target || !list || list.length === 0) return;
    try {
      const files: ImportXmlFile[] = [];
      for (const file of Array.from(list)) files.push({ name: file.name, text: await file.text() });
      setImportXml({ ...target, files });
    } catch (error) {
      await showAlert(`Falha ao ler o arquivo XML: ${(error as Error).message}`);
    }
  }

  async function saveAndCompile() {
    const tab = activeTab;
    if (!tab || !tab.connectionId || !tab.namespace || !tab.docName) return;
    const { connectionId, namespace, docName } = tab;
    const ro = effectiveReadOnly(tab, scopeRoots);
    if (ro.readOnly) {
      appendLog(
        `Não é possível salvar "${docName}": ${ro.reason ?? "o servidor marca este documento como somente leitura."}`,
        "warn",
      );
      return;
    }
    if (shouldConfirmProd(getConnectionMeta(connectionId), connectionId, prodSkips)) {
      const profile = connectionProfiles.find((p) => p.id === connectionId);
      const profileName = profile ? profile.name || `${profile.host}:${profile.port}` : connectionId;
      const answer = await confirmDialog({
        title: "Salvar e compilar em PRODUÇÃO?",
        details: [docName, `${profileName} · ${namespace}`],
        confirmLabel: "Salvar e compilar",
        allowSkip: true,
      });
      if (!answer.confirmed) {
        appendLog(`Salvar e compilar "${docName}" cancelado.`, "info");
        return;
      }
      if (answer.skipSession) prodSkips.skip(connectionId);
    }
    appendLog(`Salvando ${docName}…`);
    try {
      const lines = tab.content.split("\n");
      await window.electronAPI.atelier.saveDocument(connectionId, namespace, docName, lines);
      appendLog(`Compilando ${docName}…`);
      const output = await window.electronAPI.atelier.compile(connectionId, namespace, [docName]);
      output.forEach((line) => appendLog(line, "info"));

      const parsed = parseCompileDiagnostics(output);
      setDiagnostics((prev) => ({ ...prev, [tab.id]: parsed }));
      const errorCount = parsed.filter((d) => d.severity === "error").length;
      setCompileStatus({ docName, ok: errorCount === 0, at: new Date(), errors: errorCount });

      // Compiling can change the document server-side (e.g. IRIS appends/updates a Storage
      // definition for persistent classes), so reload it instead of just marking the local edit as saved.
      const recompiled = await window.electronAPI.atelier.getDocument(
        connectionId,
        namespace,
        docName,
      );
      const freshContent = recompiled.content.join("\n");
      setTabs((prev) =>
        prev.map((t) =>
          t.id === tab.id ? { ...t, content: freshContent, savedContent: freshContent } : t,
        ),
      );
      codeEditorRef.current?.setTabContent(tab.id, freshContent);
      appendLog(
        `${docName} salvo e compilado.`,
        parsed.some((d) => d.severity === "error") ? "error" : "success",
      );
    } catch (error) {
      appendLog(`Erro ao salvar/compilar ${docName}: ${(error as Error).message}`, "error");
      setCompileStatus({ docName, ok: false, at: new Date() });
    }
  }

  async function exportActiveClassAsXml() {
    if (!activeTab || activeTab.kind !== "code") return;
    try {
      const { xml, className } = classSourceToExportXml(activeTab.content.split("\n"));
      const suggestedName = `${className}.cls.xml`;
      if (hasElectronAPI) {
        const savedPath = await window.electronAPI.files.saveText(suggestedName, xml);
        if (savedPath) appendLog(`${className} exportado para ${savedPath}.`, "success");
      } else {
        downloadTextFile(suggestedName, xml);
        appendLog(`${suggestedName} baixado.`, "success");
      }
    } catch (error) {
      appendLog(`Erro ao exportar XML: ${(error as Error).message}`, "error");
    }
  }

  function startSidebarResize(event: React.MouseEvent) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarWidth;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    function onMove(moveEvent: MouseEvent) {
      setSidebarWidth(Math.min(600, Math.max(180, startWidth + (moveEvent.clientX - startX))));
    }
    function onUp() {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function startOutputResize(event: React.MouseEvent) {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = outputHeight;
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
    // The container's height now eases in/out on collapse — that transition would otherwise fight
    // a live drag (each mousemove's height lagging behind the cursor), so suspend it for the drag.
    setOutputResizing(true);

    function onMove(moveEvent: MouseEvent) {
      setOutputHeight(Math.min(600, Math.max(80, startHeight - (moveEvent.clientY - startY))));
    }
    function onUp() {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setOutputResizing(false);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  // Restore the previous session once, on startup. Layout was already applied through the lazy
  // initial state above; only the tabs need async work. The ref guards against StrictMode's double
  // effect invocation (which would otherwise fetch every document twice). Restoring does not wait
  // for the sidebar's connection list: documents are fetched by connectionId straight from the
  // main process, and a missing connection simply fails that one tab with a logged warning.
  useEffect(() => {
    if (restoreStartedRef.current) return;
    restoreStartedRef.current = true;
    if (!hasElectronAPI) return; // outside Tauri: nothing to restore, and never save (see below)
    restoreSession()
      .catch((error) => appendLog(`Sessão: falha ao restaurar: ${(error as Error).message}`, "warn"))
      .finally(() => setSessionReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist layout + open tabs (references only), debounced so a splitter drag doesn't write on
  // every pixel. Gated on `sessionReady` so the initial Welcome-only state can't overwrite the
  // stored session before the restore above has run.
  useEffect(() => {
    if (!sessionReady) return;
    const descriptors: SessionTab[] = [];
    let activeIndex: number | null = null;
    for (const tab of tabs) {
      let descriptor: SessionTab | null = null;
      if (tab.kind === "code" && tab.connectionId && tab.namespace && tab.docName)
        descriptor = { kind: "code", connectionId: tab.connectionId, namespace: tab.namespace, docName: tab.docName };
      else if (tab.kind === "spec" && tab.specPath) descriptor = { kind: "spec", path: tab.specPath };
      else if (tab.kind === "sql")
        descriptor =
          tab.connectionId && tab.namespace
            ? { kind: "sql", query: tab.content, connectionId: tab.connectionId, namespace: tab.namespace }
            : { kind: "sql", query: tab.content };
      // welcome, api and agent tabs are not persisted.
      if (!descriptor) continue;
      if (tab.id === activeTabId) activeIndex = descriptors.length;
      descriptors.push(descriptor);
    }
    const state: SessionState = {
      version: 1,
      sidebarWidth,
      sidebarOpen: panelOpen,
      outputHeight,
      outputOpen,
      tabs: descriptors,
      activeIndex,
      activeView,
    };
    sessionSaverRef.current.schedule(state);
  }, [sessionReady, tabs, activeTabId, sidebarWidth, panelOpen, outputHeight, outputOpen, activeView]);

  // Flush a pending debounced save when the window goes away.
  useEffect(() => {
    const saver = sessionSaverRef.current;
    window.addEventListener("beforeunload", saver.flush);
    return () => {
      window.removeEventListener("beforeunload", saver.flush);
      saver.flush();
    };
  }, []);

  // Tab context menu: closes on outside click / Escape / resize, and is clamped to the viewport.
  useEffect(() => {
    if (!tabMenu) return;
    const close = () => setTabMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const onDown = (event: MouseEvent) => {
      if (!tabMenuRef.current?.contains(event.target as Node)) close();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [tabMenu]);

  useLayoutEffect(() => {
    const el = tabMenuRef.current;
    if (!tabMenu || !el) return;
    const rect = el.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(tabMenu.x, window.innerWidth - rect.width - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(tabMenu.y, window.innerHeight - rect.height - 4))}px`;
  }, [tabMenu]);

  useEffect(() => {
    const context = getActiveServerContext();
    const findOpenTab = (docName: string) =>
      context
        ? tabs.find(
            (tab) =>
              tab.connectionId === context.connectionId &&
              tab.namespace === context.namespace &&
              tab.docName?.toLowerCase() === docName.toLowerCase(),
          )
        : undefined;
    const query = async (sql: string, params: unknown[]) => {
      if (!hasElectronAPI || !context) return [];
      try {
        return (await window.electronAPI.atelier.query(context.connectionId, context.namespace, sql, params)).rows;
      } catch {
        return [];
      }
    };
    const ORIGIN_TABLES: Record<MemberKind, string[]> = {
      method: ["CompiledMethod", "CompiledQuery"],
      property: ["CompiledProperty"],
      parameter: ["CompiledParameter"],
      any: ["CompiledMethod", "CompiledProperty", "CompiledParameter", "CompiledQuery", "CompiledIndex", "CompiledXData"],
    };
    setDefinitionNavigator({
      host: {
        async fetchDocument(docName) {
          const open = findOpenTab(docName);
          if (open) return open.content;
          if (!hasElectronAPI || !context) return null;
          try {
            const doc = await window.electronAPI.atelier.getDocument(context.connectionId, context.namespace, docName);
            return doc.content.join("\n");
          } catch {
            return null;
          }
        },
        async memberOrigin(className, member, kind) {
          const results = await Promise.all(
            ORIGIN_TABLES[kind].map((table) =>
              query(`SELECT Origin FROM %Dictionary.${table} WHERE parent = ? AND Name = ?`, [className, member]),
            ),
          );
          for (const rows of results) if (rows[0]?.Origin) return String(rows[0].Origin);
          return null;
        },
        async propertyType(className, property) {
          const rows = await query(
            "SELECT Type FROM %Dictionary.CompiledProperty WHERE parent = ? AND Name = ?",
            [className, property],
          );
          return rows[0]?.Type ? String(rows[0].Type) : null;
        },
      },
      open({ docName, line, column, content }) {
        if (!activeTab) return;
        if (docName === null || docName.toLowerCase() === activeTab.docName?.toLowerCase()) {
          if (activeTab.connectionId && activeTab.namespace && activeTab.docName) {
            recordNav({
              connectionId: activeTab.connectionId,
              namespace: activeTab.namespace,
              docName: activeTab.docName,
              line,
            });
          }
          codeEditorRef.current?.revealLine(activeTab.id, line, column);
          return;
        }
        if (!context) {
          appendLog(`Não é possível abrir "${docName}": nenhum servidor conectado.`, "error");
          return;
        }
        const open = findOpenTab(docName);
        handleOpenDocument(
          context.connectionId,
          context.namespace,
          open?.docName ?? docName,
          open?.content ?? content ?? "",
          line,
          column,
        );
      },
      notify: (message) => appendLog(message, "error"),
    });
    return () => setDefinitionNavigator(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, tabs]);

  // Powers dot-completion (##class(X)., ..Property, variable.) — see monaco/classMembers.ts and
  // objectscript-completion.ts. %Dictionary.CompiledMethod/CompiledProperty already reflect the
  // full inherited member set, so a single query per class covers superclass members too. Also
  // powers `As Type(...)` type-parameter completion (monaco/typeParameters.ts) the same way, via
  // %Dictionary.CompiledParameter — same connection/namespace, so it shares this effect.
  useEffect(() => {
    const connectionId = activeTab?.connectionId;
    const namespace = activeTab?.namespace;
    if (!hasElectronAPI || !connectionId || !namespace) {
      setClassMemberProvider(null);
      setTypeParameterProvider(null);
      return;
    }
    setClassMemberProvider(async (className) => {
      try {
        const [methods, properties] = await Promise.all([
          window.electronAPI.atelier.query(
            connectionId,
            namespace,
            "SELECT Name, ClassMethod, ReturnType FROM %Dictionary.CompiledMethod WHERE parent = ?",
            [className],
          ),
          window.electronAPI.atelier.query(
            connectionId,
            namespace,
            "SELECT Name, Type FROM %Dictionary.CompiledProperty WHERE parent = ?",
            [className],
          ),
        ]);
        const methodMembers: ClassMember[] = methods.rows.map((row) => ({
          name: String(row.Name),
          kind: "method",
          classMethod: Number(row.ClassMethod) === 1,
          returnType: row.ReturnType ? String(row.ReturnType) : undefined,
        }));
        const propertyMembers: ClassMember[] = properties.rows.map((row) => ({
          name: String(row.Name),
          kind: "property",
          classMethod: false,
          returnType: row.Type ? String(row.Type) : undefined,
        }));
        return [...methodMembers, ...propertyMembers];
      } catch {
        return [];
      }
    });
    setTypeParameterProvider(async (typeName) => {
      try {
        const result = await window.electronAPI.atelier.query(
          connectionId,
          namespace,
          "SELECT Name, Default, Description FROM %Dictionary.CompiledParameter WHERE parent = ?",
          [typeName],
        );
        return result.rows.map((row) => ({
          name: String(row.Name),
          default:
            row.Default !== null && row.Default !== undefined ? String(row.Default) : undefined,
          doc: row.Description ? String(row.Description) : undefined,
        }));
      } catch {
        return [];
      }
    });
    return () => {
      setClassMemberProvider(null);
      setTypeParameterProvider(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab?.connectionId, activeTab?.namespace]);

  // Servers can contribute custom top-level menus (Caché Studio's "server-side source control"
  // mechanism) scoped to the currently open document. Re-fetch whenever the active document changes.
  useEffect(() => {
    let cancelled = false;

    async function loadMenus() {
      const connectionId = activeTab?.connectionId;
      const namespace = activeTab?.namespace;
      const docName = activeTab?.docName;
      if (!hasElectronAPI || !connectionId || !namespace || !docName) {
        if (!cancelled) setStudioMenus([]);
        return;
      }
      try {
        const enabled = await window.electronAPI.atelier.isStudioExtensionEnabled(
          connectionId,
          namespace,
        );
        if (!enabled) {
          if (!cancelled) setStudioMenus([]);
          appendLog(
            `Menus customizados do servidor não carregados: a extensão Studio não está habilitada no namespace "${namespace}".`,
            "info",
          );
          return;
        }
        const menus = await window.electronAPI.atelier.getStudioMenus(
          connectionId,
          namespace,
          "main",
          docName,
        );
        if (!cancelled) setStudioMenus(menus);
      } catch (error) {
        if (!cancelled) setStudioMenus([]);
        appendLog(
          `Falha ao carregar menus customizados do servidor: ${error instanceof Error ? error.message : String(error)}`,
          "error",
        );
      }
    }

    void loadMenus();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab?.connectionId, activeTab?.namespace, activeTab?.docName]);

  const pendingCloseTab = pendingCloseId
    ? tabs.find((tab) => tab.id === pendingCloseId)
    : undefined;

  function openPalette(initialQuery = "") {
    setPaletteInitialQuery(initialQuery);
    setPaletteOpen(true);
  }

  const hasSpec = activeTab?.kind === "spec";
  const commands: Command[] = [
    {
      id: "file.open",
      title: "Abrir Classe…",
      category: "Arquivo",
      shortcut: "Ctrl+O",
      run: () => setQuickOpenOpen(true),
    },
    {
      id: "file.openAlias",
      title: "Abrir Classe…",
      category: "Arquivo",
      shortcut: "Ctrl+P",
      hidden: true,
      run: () => setQuickOpenOpen(true),
    },
    {
      id: "file.save",
      title: hasSpec ? "Salvar" : "Salvar e Compilar",
      category: "Arquivo",
      shortcut: "Ctrl+S",
      when: () => (hasSpec ? !!activeTab?.specPath : !!activeTab?.connectionId),
      run: saveActiveTab,
    },
    {
      id: "file.exportXml",
      title: "Exportar Classe como XML…",
      category: "Arquivo",
      when: () => activeTab?.kind === "code",
      run: () => {
        if (activeTab?.kind !== "code") return;
        if (hasElectronAPI && activeTab.docName) {
          connectionsPanelRef.current?.openExportDialog([activeTab.docName]);
        } else {
          void exportActiveClassAsXml();
        }
      },
    },
    {
      id: "file.compareWithRoot",
      title: "Comparar com outra raiz…",
      category: "Arquivo",
      when: () =>
        activeTab?.kind === "code" &&
        !!activeTab.connectionId &&
        !!activeTab.namespace &&
        canCompareDocument(
          { connectionId: activeTab.connectionId, namespace: activeTab.namespace, docName: activeTab.docName },
          scopeRoots,
        ),
      run: () => {
        if (activeTab) compareTabWithRoot(activeTab);
      },
    },
    {
      id: "file.apiTester",
      title: "Testar Rotas da API…",
      category: "Arquivo",
      when: () =>
        activeTab?.kind === "code" &&
        !!activeTab?.connectionId &&
        !!activeTab.namespace &&
        !!activeTab.docName,
      run: openApiTesterForActiveTab,
    },
    {
      id: "file.importXml",
      title: "Importar XML…",
      category: "Arquivo",
      run: () => void startImportXml(),
    },
    {
      id: "file.importTheme",
      title: "Importar Tema…",
      category: "Arquivo",
      run: () => fileInputRef.current?.click(),
    },
    {
      id: "view.connections",
      title: "Barra Lateral",
      category: "Ver",
      checked: () => panelOpen,
      run: () => setPanelOpen((open) => !open),
    },
    {
      id: "view.explorer",
      title: "Explorador",
      category: "Ver",
      shortcut: "Ctrl+Shift+E",
      run: () => showActivityView("explorer"),
    },
    {
      id: "view.servers",
      title: "Servidores",
      category: "Ver",
      run: () => showActivityView("servers"),
    },
    {
      id: "view.specs",
      title: "Specs",
      category: "Ver",
      run: () => showActivityView("specs"),
    },
    {
      id: "view.classInspector",
      title: "Alternar Inspector de classe",
      category: "Ver",
      when: () => isClsCodeTab,
      checked: () => inspectorOpen,
      run: () =>
        setInspectorOpen((open) => {
          saveInspectorOpen(!open);
          return !open;
        }),
    },
    {
      id: "view.studioInspector",
      title: "Abrir Inspector (Studio)",
      category: "Ver",
      when: () => isClsCodeTab,
      run: openStudioInspector,
    },
    {
      id: "view.output",
      title: "Saída (Output)",
      category: "Ver",
      checked: () => outputOpen,
      run: () => setOutputOpen((open) => !open),
    },
    {
      id: "view.commandCenter",
      title: "Buscar classe…",
      category: "Ver",
      run: () => setQuickOpenOpen(true),
    },
    {
      id: "nav.back",
      title: "Voltar",
      category: "Navegar",
      shortcut: "Alt+ArrowLeft",
      when: () => canBack(navHistory),
      run: navigateBack,
    },
    {
      id: "nav.forward",
      title: "Avançar",
      category: "Navegar",
      shortcut: "Alt+ArrowRight",
      when: () => canForward(navHistory),
      run: navigateForward,
    },
    {
      id: "view.revealInExplorer",
      title: "Revelar no explorador",
      category: "Ver",
      run: () => revealTabInExplorer(),
    },
    {
      id: "view.findInFiles",
      title: "Busca",
      category: "Ver",
      shortcut: "Ctrl+Shift+F",
      run: openFindInFiles,
    },
    {
      id: "palette.show",
      title: "Mostrar todos os comandos",
      category: "Ver",
      shortcut: "Ctrl+Shift+P",
      run: openPalette,
    },
    {
      id: "palette.showF1",
      title: "Mostrar todos os comandos",
      category: "Ver",
      shortcut: "F1",
      hidden: true,
      run: openPalette,
    },
    { id: "view.sql", title: "Consulta SQL…", category: "Ver", run: () => void openSqlFromCommand() },
    {
      id: "view.settings",
      title: "Configurações…",
      category: "Preferências",
      run: () => setSettingsOpen(true),
    },
    {
      id: "workspace.switch",
      title: "Workspace: Trocar workspace…",
      category: "Workspace",
      run: () => setWorkspaceMenuRequest((n) => n + 1),
    },
    {
      id: "servers.importStudio",
      title: "Servidores: Importar do Studio…",
      category: "Servidores",
      run: () => connectionsPanelRef.current?.openStudioImport(),
    },
    {
      id: "workspace.manage",
      title: "Workspace: Gerenciar workspaces…",
      category: "Workspace",
      run: () => setWorkspacesOpen(true),
    },
    ...(
      [
        ["edit.undo", "Desfazer", "Ctrl+Z", "undo"],
        ["edit.redo", "Refazer", "Ctrl+Y", "redo"],
        ["edit.find", "Localizar", "Ctrl+F", "actions.find"],
        ["edit.replace", "Substituir", "Ctrl+H", "editor.action.startFindReplaceAction"],
        ["edit.gotoLine", "Ir para Linha…", "Ctrl+G", "editor.action.gotoLine"],
        ["edit.goToDefinition", "Ir para Definição", "F12", "objectscript.goToDefinition"],
        ["edit.goToSymbol", "Ir para Símbolo no Editor…", "Ctrl+Shift+O", "editor.action.quickOutline"],
        ["edit.toggleComment", "Alternar Comentário de Linha", "Ctrl+/", "editor.action.commentLine"],
        ["edit.blockComment", "Alternar Comentário de Bloco", "Shift+Alt+A", "editor.action.blockComment"],
        ["edit.foldAll", "Recolher Tudo", "Ctrl+K Ctrl+0", "editor.foldAll"],
        ["edit.unfoldAll", "Expandir Tudo", "Ctrl+K Ctrl+J", "editor.unfoldAll"],
      ] as const
    ).map(
      ([id, title, shortcut, actionId]): Command => ({
        id,
        title,
        category: "Editar",
        shortcut,
        global: false,
        when: () => activeTab?.kind === "code",
        run: () => codeEditorRef.current?.runAction(actionId),
      }),
    ),
    {
      id: "help.shortcuts",
      title: "Atalhos de Teclado",
      category: "Ajuda",
      run: () => setShortcutsOpen(true),
    },
    {
      id: "help.checkUpdates",
      title: "Verificar Atualizações",
      category: "Ajuda",
      when: () => hasElectronAPI,
      run: () => void window.electronAPI.updater.check(),
    },
    {
      id: "help.about",
      title: "Sobre o Typer",
      category: "Ajuda",
      run: () => setAboutOpen(true),
    },
    {
      id: "agent.open",
      title:
        activeTab?.connectionId && activeTab?.namespace
          ? `Abrir agente: ${activeTab.namespace}…`
          : "Abrir agente…",
      category: "Agente",
      when: () => (!!activeTab?.connectionId && !!activeTab?.namespace) || scopeRoots.length > 0,
      run: () => void openAgentFromCommand(),
    },
    {
      id: "agent.toggleDock",
      title: "Alternar painel do agente",
      category: "Agente",
      when: () => agentPosition === "right",
      checked: () => agentDockOpen,
      run: toggleAgentDock,
    },
    {
      id: "tabs.close",
      title: "Fechar aba",
      category: "Abas",
      shortcut: "Ctrl+W",
      run: () => {
        if (activeTabId) closeTab(activeTabId);
      },
    },
    {
      id: "tabs.closeAlias",
      title: "Fechar aba",
      category: "Abas",
      shortcut: "Ctrl+F4",
      hidden: true,
      run: () => {
        if (activeTabId) closeTab(activeTabId);
      },
    },
    {
      id: "tabs.nextAlias",
      title: "Próxima aba",
      category: "Abas",
      shortcut: "Ctrl+PageDown",
      hidden: true,
      run: () => {
        const nextId = cycleTabId(tabsRef.current, activeTabId, 1);
        if (nextId) setActiveTabId(nextId);
      },
    },
    {
      id: "tabs.previousAlias",
      title: "Aba anterior",
      category: "Abas",
      shortcut: "Ctrl+PageUp",
      hidden: true,
      run: () => {
        const nextId = cycleTabId(tabsRef.current, activeTabId, -1);
        if (nextId) setActiveTabId(nextId);
      },
    },
    {
      id: "tabs.next",
      title: "Próxima aba",
      category: "Abas",
      shortcut: "Ctrl+Tab",
      run: () => {
        const nextId = cycleTabId(tabsRef.current, activeTabId, 1);
        if (nextId) setActiveTabId(nextId);
      },
    },
    {
      id: "tabs.previous",
      title: "Aba anterior",
      category: "Abas",
      shortcut: "Ctrl+Shift+Tab",
      run: () => {
        const nextId = cycleTabId(tabsRef.current, activeTabId, -1);
        if (nextId) setActiveTabId(nextId);
      },
    },
  ];
  useCommandDispatcher(commands);

  const menuLayout: MenuLayout[] = [
    {
      label: "Arquivo",
      items: [
        "file.open",
        "file.save",
        "-",
        "file.exportXml",
        "file.importXml",
        "file.apiTester",
        "-",
        "workspace.manage",
        {
          label: "Preferências",
          submenu: [
            "view.settings",
            {
              label: "Tema",
              submenu: themes.map((theme) => ({
                label: theme.label,
                checked: theme.id === themeId,
                onSelect: () => selectTheme(theme.id),
              })),
            },
            "file.importTheme",
          ],
        },
      ],
    },
    {
      label: "Editar",
      items: [
        "edit.undo",
        "edit.redo",
        "-",
        "edit.find",
        "edit.replace",
        "edit.gotoLine",
        "-",
        "edit.goToDefinition",
        "edit.goToSymbol",
        "-",
        "edit.toggleComment",
        "edit.blockComment",
      ],
    },
    {
      label: "Ver",
      items: [
        "palette.show",
        "-",
        "view.connections",
        "view.output",
        "-",
        "view.explorer",
        "view.findInFiles",
        "view.servers",
        "view.specs",
        "-",
        "view.classInspector",
        "view.studioInspector",
        "view.revealInExplorer",
        "view.sql",
      ],
    },
    { label: "Agente", items: ["agent.open", "agent.toggleDock"] },
  ];

  const studioSubmenus = studioMenus
    .filter((menu) => menu.items.length > 0)
    .map((menu) => ({
      label: menu.name,
      submenu: menu.items
        .filter((item) => Number(item.separator) !== 1)
        .map((item) => ({
          label: item.name,
          // Confirmed real (not cosmetic): clicking with enabled=0 returns a literal action=0
          // no-op from the server, so respecting this flag is correct.
          disabled: Number(item.enabled) === 0,
          // The server resolves actions by a composite "menuId,itemId" string, not the bare item id
          // (confirmed from vscode-objectscript's prepareMenuItems: `id: `${sub.id},${el.id}``).
          onSelect: () => void runStudioAction(`${menu.id},${item.id}`),
        })),
    }));
  if (studioSubmenus.length > 0) {
    menuLayout.push({ label: "Controle de Código", items: studioSubmenus });
  }
  menuLayout.push({ label: "Ajuda", items: ["help.shortcuts", "help.checkUpdates", "-", "help.about"] });

  const menus: MenuDef[] = buildMenus(menuLayout, commands);

  return (
    <>
      <div
        className={`titlebar${prodColor ? " prod-stripe" : ""}`}
        style={prodColor ? ({ "--prod-stripe-color": prodColor } as React.CSSProperties) : undefined}
        onDoubleClick={() => hasElectronAPI && window.electronAPI.windowControls.toggleMaximize()}
      >
        <AppLogo />
        <MenuBar menus={menus} />
        <span className="titlebar-title" />
        <WorkspaceSwitcher onManage={() => setWorkspacesOpen(true)} openRequest={workspaceMenuRequest} />
        <TitleBarCenter
          context={serverContext}
          canBack={canBack(navHistory)}
          canForward={canForward(navHistory)}
          onBack={navigateBack}
          onForward={navigateForward}
          onOpenSearch={() => setQuickOpenOpen(true)}
          onChangeNamespace={(namespace) => connectionsPanelRef.current?.changeNamespace(namespace)}
        />
        <span className="titlebar-title" />
        <div className="titlebar-toggles" onDoubleClick={(event) => event.stopPropagation()}>
          <button
            type="button"
            className="titlebar-icon-button"
            title="Alternar barra lateral"
            aria-label="Alternar barra lateral"
            aria-pressed={panelOpen}
            onClick={() => setPanelOpen((open) => !open)}
          >
            <Icon icon={PanelLeft} size={14} />
          </button>
          <button
            type="button"
            className="titlebar-icon-button"
            title="Alternar painel inferior"
            aria-label="Alternar painel inferior"
            aria-pressed={outputOpen}
            onClick={() => setOutputOpen((open) => !open)}
          >
            <Icon icon={PanelBottom} size={14} />
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importThemeFile(file);
            event.target.value = "";
          }}
        />
        <input
          ref={xmlInputRef}
          type="file"
          accept=".xml,application/xml,text/xml"
          multiple
          hidden
          onChange={(event) => {
            const list = event.target.files;
            void handleXmlFilesPicked(list);
            event.target.value = "";
          }}
        />
        {updateStatus?.state === "downloading" && (
          <div className="update-pill" title={`Baixando atualização… ${updateStatus.percent}%`}>
            Baixando atualização… {updateStatus.percent}%
          </div>
        )}
        {updateStatus?.state === "downloaded" && (
          <button
            type="button"
            className="update-pill update-pill-ready"
            title={`Versão ${updateStatus.version} pronta para instalar`}
            onClick={() => void window.electronAPI.updater.install()}
          >
            Reiniciar e Atualizar
          </button>
        )}
        <div className="window-controls">
          <button
            type="button"
            className="window-control window-control-minimize"
            title="Minimizar"
            onClick={() => hasElectronAPI && window.electronAPI.windowControls.minimize()}
          >
            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
              <path d="M0 5h10" stroke="currentColor" strokeWidth="1" />
            </svg>
          </button>
          <button
            type="button"
            className="window-control window-control-maximize"
            title="Maximizar"
            onClick={() => hasElectronAPI && window.electronAPI.windowControls.toggleMaximize()}
          >
            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
              <rect
                x="0.5"
                y="0.5"
                width="9"
                height="9"
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
              />
            </svg>
          </button>
          <button
            type="button"
            className="window-control window-control-close"
            title="Fechar"
            onClick={() => hasElectronAPI && window.electronAPI.windowControls.close()}
          >
            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
              <path d="M0 0l10 10M10 0L0 10" stroke="currentColor" strokeWidth="1" />
            </svg>
          </button>
        </div>
      </div>
      <div className="workbench">
        <ActivityBar
          activeView={activeView}
          sidebarOpen={panelOpen}
          onSelect={selectActivityView}
        />
        {/* Kept mounted when closed so the connection, namespace and tree state survive. */}
        <>
            <div className="sidebar-container" style={{ width: sidebarWidth, display: panelOpen ? undefined : "none" }}>
              <div className="sidebar-view" hidden={activeView === "search" || activeView === "inspector"}>
              <ConnectionsPanel
                ref={connectionsPanelRef}
                view={activeView === "search" || activeView === "inspector" ? "explorer" : activeView}
                onOpenDocument={handleOpenDocument}
                onLog={appendLog}
                onDocumentDeleted={handleDocumentDeleted}
                onDocumentRenamed={handleDocumentRenamed}
                onOpenApiTester={(connectionId, namespace, docName) =>
                  void openApiTesterForDocument(connectionId, namespace, docName)
                }
                onOpenAgent={openAgent}
                onCompareDocument={
                  scopeRoots.length >= 2
                    ? (connectionId, namespace, docName) =>
                        void compareDocumentWithRoot({ connectionId, namespace, docName })
                    : undefined
                }
                onOpenSpec={openSpecTab}
                onSpecDeleted={handleSpecDeleted}
                onSpecRenamed={handleSpecRenamed}
                onGenerateSpecsWithAgent={openAgentWithDraft}
                onContextChange={setServerContext}
                activeDocument={
                  activeTab?.connectionId && activeTab.namespace && activeTab.docName
                    ? {
                        connectionId: activeTab.connectionId,
                        namespace: activeTab.namespace,
                        docName: activeTab.docName,
                      }
                    : null
                }
              />
              </div>
              <div className="sidebar sidebar-search" hidden={activeView !== "search"}>
                <SearchPanel
                  query={searchQuery}
                  onQueryChange={setSearchQuery}
                  mask={searchMask}
                  onMaskChange={setSearchMask}
                  caseSensitive={searchCaseSensitive}
                  onCaseSensitiveChange={setSearchCaseSensitive}
                  onSearch={() => void runFindInFiles()}
                  onCancel={cancelSearch}
                  running={searchRunning}
                  status={searchStatus}
                  results={searchResults}
                  onOpenResult={(match) => void openSearchResult(match)}
                  focusToken={searchFocusToken}
                  scope={searchScope}
                  scopeOptions={searchScopeOptions}
                  onScopeChange={(value) => {
                    setSearchScopeRaw(value);
                    saveStoredScope(SEARCH_SCOPE_KEY, value);
                  }}
                  showRootHeaders={searchRootCount > 1}
                  active={activeView === "search"}
                />
              </div>
              <div className="sidebar sidebar-inspector" hidden={activeView !== "inspector"}>
                {isClsCodeTab && activeTab ? (
                  <StudioInspector
                    key={activeTab.id}
                    content={activeTab.content}
                    savedContent={activeTab.savedContent}
                    readOnlyReason={
                      effectiveReadOnly(activeTab, scopeRoots).readOnly
                        ? (effectiveReadOnly(activeTab, scopeRoots).reason ?? "Documento somente leitura")
                        : undefined
                    }
                    onReplaceLines={(startLine, endLine, text) =>
                      codeEditorRef.current?.replaceLines(activeTab.id, startLine, endLine, text) ?? false
                    }
                  />
                ) : (
                  <div className="ui-empty">Abra uma classe .cls para inspecionar.</div>
                )}
              </div>
            </div>
            {panelOpen && <div className="resize-handle resize-handle-x" onMouseDown={startSidebarResize} />}
        </>
        <div className="editor-column">
          <div className="tab-bar">
            <div className="tab-bar-scroll">
              {tabs.map((tab) => (
                <div
                  key={tab.id}
                  style={
                    prodMetaFor(tab.connectionId)
                      ? ({ "--prod-stripe-color": environmentColor(prodMetaFor(tab.connectionId)!) } as React.CSSProperties)
                      : undefined
                  }
                  className={`tab${prodMetaFor(tab.connectionId) ? " prod-tab" : ""}${tab.id === activeTabId ? " active" : ""}${
                    dragTabId === tab.id ? " dragging" : ""
                  }${tabDrop?.id === tab.id ? (tabDrop.after ? " drop-after" : " drop-before") : ""}`}
                  draggable
                  onDragStart={(event) => {
                    if ((event.target as HTMLElement).closest(".tab-close")) {
                      event.preventDefault();
                      return;
                    }
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", tab.id);
                    setDragTabId(tab.id);
                  }}
                  onDragOver={(event) => {
                    if (!dragTabId) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    const rect = event.currentTarget.getBoundingClientRect();
                    const after = event.clientX > rect.left + rect.width / 2;
                    setTabDrop((prev) =>
                      prev?.id === tab.id && prev.after === after ? prev : { id: tab.id, after },
                    );
                  }}
                  onDrop={(event) => {
                    if (!dragTabId) return;
                    event.preventDefault();
                    const rect = event.currentTarget.getBoundingClientRect();
                    handleTabDrop(tab.id, event.clientX > rect.left + rect.width / 2);
                  }}
                  onDragEnd={() => {
                    setDragTabId(null);
                    setTabDrop(null);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setTabMenu({ x: event.clientX, y: event.clientY, tabId: tab.id });
                  }}
                  onClick={() => setActiveTabId(tab.id)}
                  onMouseDown={(event) => {
                    if (event.button === 1) event.preventDefault();
                  }}
                  onAuxClick={(event) => {
                    if (event.button === 1) closeTab(tab.id);
                  }}
                  title={
                    [tabDisplay.get(tab.id)?.tooltip, tabRoOf(tab).readOnly ? (tabRoOf(tab).reason ?? "Somente leitura") : undefined]
                      .filter(Boolean)
                      .join(" — ") || undefined
                  }
                >
                  <span className="tab-title">
                    {tab.connectionId && <ConnectionEnvDot connectionId={tab.connectionId} />}
                    {tab.kind === "sql" && <Icon icon={Database} size={14} />}
                    {tab.kind === "api" && <Icon icon={PlugZap} size={14} />}
                    {tab.kind === "agent" && <Icon icon={Bot} size={14} />}
                    {tab.kind === "spec" && <Icon icon={FileText} size={14} />}
                    {tab.kind === "welcome" && <Icon icon={Home} size={14} />}
                    {tab.kind === "diff" && <Icon icon={GitCompare} size={14} />}
                    {tabRoOf(tab).readOnly && <Icon icon={Lock} size={14} />}
                    {tabDisplay.get(tab.id)?.title ?? tab.title}
                    {isDirty(tab) && <Icon icon={Circle} size={8} fill="currentColor" />}
                  </span>
                  <button
                      type="button"
                      className="tab-close"
                      onClick={(event) => {
                        event.stopPropagation();
                        closeTab(tab.id);
                      }}
                      title="Fechar"
                      aria-label="Fechar aba"
                    >
                      <Icon icon={X} size={14} />
                    </button>
                </div>
              ))}
            </div>
            <div className="tab-bar-actions">
              <button
                type="button"
                className="tab-new"
                onClick={() => void openSqlFromCommand()}
                title="Nova consulta SQL"
                aria-label="Nova consulta SQL"
              >
                <Icon icon={Database} />
              </button>
            </div>
          </div>
          <div className={`editor-area${inspectorOpen && isClsCodeTab ? " with-inspector" : ""}`}>
            <div
              className="editor-surface"
              style={{
                display:
                  activeTab?.kind === "code" || activeTab?.kind === "spec" ? "block" : "none",
              }}
            >
              <CodeEditor
                ref={codeEditorRef}
                tabs={tabs
                  .filter((tab) => tab.kind === "code" || tab.kind === "spec")
                  .map((tab) => ({
                    id: tab.id,
                    title: tab.title,
                    content: tab.content,
                    readOnly: effectiveReadOnly(tab, scopeRoots).readOnly,
                  }))}
                activeTabId={
                  activeTab?.kind === "code" || activeTab?.kind === "spec" ? activeTabId : null
                }
                onContentChange={updateTabContent}
                diagnostics={diagnostics}
                theme={themeId}
                onCursorChange={cursorStore.set}
              />
            </div>
            {inspectorOpen && isClsCodeTab && activeTab && (
              <ClassInspector
                content={activeTab.content}
                onReveal={(line) => codeEditorRef.current?.revealLine(activeTab.id, line)}
                readOnlyReason={
                  effectiveReadOnly(activeTab, scopeRoots).readOnly
                    ? (effectiveReadOnly(activeTab, scopeRoots).reason ?? "Documento somente leitura")
                    : undefined
                }
                onApplyEdit={(member, changes) => {
                  const edit = computeMemberEdit(activeTab.content, member, changes);
                  if (!edit) return false;
                  // Goes through the Monaco model (undoable); its change listener marks the tab dirty.
                  return (
                    codeEditorRef.current?.replaceLines(
                      activeTab.id,
                      edit.startLine,
                      edit.endLine,
                      edit.text,
                    ) ?? false
                  );
                }}
                onOpenStudio={openStudioInspector}
                onClose={() => {
                  setInspectorOpen(false);
                  saveInspectorOpen(false);
                }}
              />
            )}
            {activeTab?.kind === "diff" && activeTab.diff && (
              <div className="editor-surface" key={activeTab.id}>
                <DiffEditorView
                  docName={activeTab.diff.docName}
                  original={activeTab.diff.original}
                  modified={activeTab.content}
                  theme={themeId}
                />
              </div>
            )}
            {activeTab?.kind === "welcome" && (
              <div className="editor-surface">
                <WelcomePanel
                  onNewSql={() => void openSqlFromCommand()}
                  onOpenClass={() => setQuickOpenOpen(true)}
                  onFindInFiles={openFindInFiles}
                  onImportTheme={() => fileInputRef.current?.click()}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onShowSidebar={() => setPanelOpen(true)}
                />
              </div>
            )}
            {tabs
              .filter((tab) => tab.kind === "sql")
              .map((tab) => (
                <div
                  key={tab.id}
                  className="editor-surface"
                  style={{ display: tab.id === activeTabId ? "block" : "none" }}
                >
                  <SqlRunner
                    onLog={appendLog}
                    initialConnectionId={tab.connectionId}
                    initialNamespace={tab.namespace}
                    onRootChange={(connectionId, namespace) =>
                      setTabs((prev) =>
                        prev.map((t) =>
                          t.id === tab.id && (t.connectionId !== connectionId || t.namespace !== namespace)
                            ? { ...t, connectionId, namespace }
                            : t,
                        ),
                      )
                    }
                    initialSql={tab.content || undefined}
                    onSqlChange={(sql) =>
                      setTabs((prev) =>
                        prev.map((t) =>
                          t.id === tab.id && t.content !== sql ? { ...t, content: sql, savedContent: sql } : t,
                        ),
                      )
                    }
                  />
                </div>
              ))}
            {tabs
              .filter(
                (tab) => tab.kind === "api" && tab.connectionId && tab.namespace && tab.docName,
              )
              .map((tab) => (
                <div
                  key={tab.id}
                  className="editor-surface"
                  style={{ display: tab.id === activeTabId ? "block" : "none" }}
                >
                  <ApiTester
                    connectionId={tab.connectionId!}
                    namespace={tab.namespace!}
                    docName={tab.docName!}
                    sourceContent={tab.content}
                    onLog={appendLog}
                  />
                </div>
              ))}
            {tabs
              .filter((tab) => tab.kind === "agent" && tab.connectionId && tab.namespace)
              .map((tab) => (
                <div
                  key={tab.id}
                  className="editor-surface"
                  style={{ display: tab.id === activeTabId ? "block" : "none" }}
                >
                  <AgentPanel
                    connectionId={tab.connectionId!}
                    namespace={tab.namespace!}
                    onLog={appendLog}
                    onDocumentSaved={handleAgentDocumentSaved}
                    draftPrompt={draftFor(tab.connectionId!, tab.namespace!)}
                    onDraftConsumed={() => setAgentDraft(null)}
                    onOpenChange={(change) =>
                      openAgentChange({ connectionId: tab.connectionId!, namespace: tab.namespace! }, change)
                    }
                    onBusyChange={(busy) =>
                      setBusyAgentTabs((prev) => {
                        if (prev.has(tab.id) === busy) return prev;
                        const next = new Set(prev);
                        if (busy) next.add(tab.id);
                        else next.delete(tab.id);
                        return next;
                      })
                    }
                  />
                </div>
              ))}
          </div>
          {outputOpen && (
            <div className="resize-handle resize-handle-y" onMouseDown={startOutputResize} />
          )}
          <div
            className="output-container"
            style={{
              height: outputOpen ? outputHeight : OUTPUT_COLLAPSED_HEIGHT,
              transition: outputResizing ? "none" : "height 0.18s ease",
            }}
          >
            <OutputPanel
              lines={logLines}
              onClear={() => setLogLines([])}
              collapsed={!outputOpen}
              onToggleCollapsed={() => setOutputOpen((open) => !open)}
            />
          </div>
        </div>
        {dockRoot && (
          <>
            {agentDockOpen && (
              <div className="resize-handle resize-handle-x" onMouseDown={startDockResize} />
            )}
            <aside
              className="agent-dock"
              style={{ width: agentDockWidth, display: agentDockOpen ? "flex" : "none" }}
              aria-label="Painel do agente"
            >
              <div className="agent-dock-body">
                <AgentPanel
                  key={`${dockRoot.connectionId}|${dockRoot.namespace}`}
                  connectionId={dockRoot.connectionId}
                  namespace={dockRoot.namespace}
                  variant="dock"
                  draftPrompt={draftFor(dockRoot.connectionId, dockRoot.namespace)}
                    onDraftConsumed={() => setAgentDraft(null)}
                  headerActions={
                    <>
                      {!dockBusy &&
                        activeTab?.connectionId &&
                        activeTab.namespace &&
                        (activeTab.connectionId !== dockRoot.connectionId ||
                          activeTab.namespace !== dockRoot.namespace) && (
                          <button
                            type="button"
                            className="ui-btn ui-btn-icon"
                            title={`Usar a raiz da aba ativa: ${activeTab.namespace}`}
                            onClick={() =>
                              setDockRoot({
                                connectionId: activeTab.connectionId!,
                                namespace: activeTab.namespace!,
                              })
                            }
                          >
                            <Icon icon={Repeat} size={14} />
                          </button>
                        )}
                      <button
                        type="button"
                        className="ui-btn ui-btn-icon"
                        title="Fechar painel do agente"
                        onClick={closeAgentDock}
                      >
                        <Icon icon={X} size={14} />
                      </button>
                    </>
                  }
                  onLog={appendLog}
                  onDocumentSaved={handleAgentDocumentSaved}
                  onOpenChange={(change) => openAgentChange(dockRoot, change)}
                  onBusyChange={(busy) =>
                    setBusyAgentTabs((prev) => {
                      if (prev.has(AGENT_DOCK_BUSY_KEY) === busy) return prev;
                      const next = new Set(prev);
                      if (busy) next.add(AGENT_DOCK_BUSY_KEY);
                      else next.delete(AGENT_DOCK_BUSY_KEY);
                      return next;
                    })
                  }
                />
              </div>
            </aside>
          </>
        )}
      </div>
      <StatusBar
        context={resolveStatusContext(activeTab, serverContext)}
        showCursor={activeTab?.kind === "code"}
        readOnly={activeTab ? effectiveReadOnly(activeTab, scopeRoots).readOnly : false}
        readOnlyReason={activeTab ? effectiveReadOnly(activeTab, scopeRoots).reason : undefined}
        compile={compileStatus}
        agentBusy={busyAgentTabs.size > 0}
        version={appVersion}
        updateStatus={updateStatus}
        onOpenOutput={() => setOutputOpen(true)}
        onInstallUpdate={() => void window.electronAPI.updater.install()}
      />

      {pendingCloseTab && (
        <div className="modal-overlay" onClick={() => setPendingCloseId(null)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <h4>Fechar sem salvar?</h4>
            <p>
              "{pendingCloseTab.title}" tem alterações não salvas. Fechar mesmo assim descarta essas
              alterações.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                onClick={() => {
                  removeTab(pendingCloseTab.id);
                  setPendingCloseId(null);
                }}
              >
                Fechar sem salvar
              </button>
              <button type="button" onClick={() => setPendingCloseId(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingBulkCloseIds && (
        <div className="modal-overlay" onClick={() => setPendingBulkCloseIds(null)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <h4>Fechar sem salvar?</h4>
            <p>
              {tabs.filter((tab) => pendingBulkCloseIds.includes(tab.id) && isDirty(tab)).length}{" "}
              aba(s) com alterações não salvas serão fechadas. Fechar mesmo assim descarta essas
              alterações.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                onClick={() => {
                  removeTabs(pendingBulkCloseIds);
                  setPendingBulkCloseIds(null);
                }}
              >
                Fechar sem salvar
              </button>
              <button type="button" onClick={() => setPendingBulkCloseIds(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {tabMenu &&
        (() => {
          const menuTab = tabs.find((t) => t.id === tabMenu.tabId);
          if (!menuTab) return null;
          const canReveal = menuTab.kind === "code" && !!menuTab.connectionId && !!menuTab.docName;
          const canCompare =
            menuTab.kind === "code" &&
            !!menuTab.connectionId &&
            !!menuTab.namespace &&
            canCompareDocument(
              { connectionId: menuTab.connectionId, namespace: menuTab.namespace, docName: menuTab.docName },
              scopeRoots,
            );
          const run = (action: () => void) => () => {
            setTabMenu(null);
            action();
          };
          return (
            <ul
              ref={tabMenuRef}
              className="context-menu"
              style={{ left: tabMenu.x, top: tabMenu.y }}
              onContextMenu={(event) => event.preventDefault()}
            >
              <li onClick={run(() => closeTab(menuTab.id))}>Fechar</li>
              <li onClick={run(() => closeTabs("others", menuTab.id))}>Fechar outras</li>
              <li onClick={run(() => closeTabs("right", menuTab.id))}>Fechar à direita</li>
              <li onClick={run(() => closeTabs("all", menuTab.id))}>Fechar todas</li>
              <li
                onClick={run(() => {
                  void navigator.clipboard
                    .writeText(menuTab.docName ?? menuTab.title)
                    .catch(() => appendLog("Não foi possível copiar o nome da aba.", "warn"));
                })}
              >
                Copiar nome
              </li>
              <li
                className={canReveal ? undefined : "disabled"}
                onClick={canReveal ? run(() => revealTabInExplorer(menuTab.id)) : undefined}
              >
                Revelar no explorador
              </li>
              <li
                className={canCompare ? undefined : "disabled"}
                onClick={canCompare ? run(() => compareTabWithRoot(menuTab)) : undefined}
              >
                Comparar com…
              </li>
            </ul>
          );
        })()}

      {pendingWindowClose && (
        <div className="modal-overlay" onClick={() => setPendingWindowClose(false)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <h4>Fechar sem salvar?</h4>
            <p>
              Há {tabs.filter(isDirty).length} aba(s) com alterações não salvas. Fechar o programa
              agora descarta essas alterações.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                onClick={() => {
                  setPendingWindowClose(false);
                  void window.electronAPI.windowControls.confirmClose();
                }}
              >
                Fechar sem salvar
              </button>
              <button type="button" onClick={() => setPendingWindowClose(false)}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {studioDialog && <StudioDialogModal request={studioDialog} />}

      {settingsOpen && (
        <SettingsModal
          themes={themes}
          themeId={themeId}
          onSelectTheme={selectTheme}
          onImportThemeClick={() => fileInputRef.current?.click()}
          accentOverride={accentOverride}
          onSelectAccent={selectAccent}
          updateStatus={updateStatus}
          onCheckForUpdates={() => void window.electronAPI.updater.check()}
          onInstallUpdate={() => void window.electronAPI.updater.install()}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {shortcutsOpen && (
        <KeyboardShortcutsModal commands={commands} onClose={() => setShortcutsOpen(false)} />
      )}
      {aboutOpen && <AboutModal onClose={() => setAboutOpen(false)} />}
      {workspacesOpen && <WorkspacesModal onClose={() => setWorkspacesOpen(false)} />}

      {paletteOpen && (
        <CommandPalette
          commands={commands}
          initialQuery={paletteInitialQuery}
          onClose={() => setPaletteOpen(false)}
        />
      )}

      {importXml && (
        <ImportXmlModal
          connectionId={importXml.connectionId}
          namespace={importXml.namespace}
          rootLabel={scopeLabelOf(importXml.connectionId, importXml.namespace)}
          files={importXml.files}
          appendLog={appendLog}
          onImported={() =>
            connectionsPanelRef.current?.refreshDocuments(importXml.connectionId, importXml.namespace)
          }
          onClose={() => setImportXml(null)}
        />
      )}

      {rootPicker && (
        <RootPickerModal
          roots={rootPicker.roots}
          labelOf={scopeLabelOf}
          purpose={rootPicker.purpose}
          onPick={settleRootPicker}
          onCancel={() => settleRootPicker(null)}
        />
      )}

      {quickOpenOpen && (
        <QuickOpenClassModal
          roots={scopeRoots}
          activeContext={getActiveServerContext()}
          labelOf={scopeLabelOf}
          onOpen={(entry) => {
            setQuickOpenOpen(false);
            void openClassByName(entry.className, entry);
          }}
          onClose={() => setQuickOpenOpen(false)}
          onSwitchToCommands={(rest) => {
            setQuickOpenOpen(false);
            openPalette(rest);
          }}
        />
      )}
    </>
  );
}

export default App;
