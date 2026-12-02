import { ChevronDown, ChevronRight, FileText } from "lucide-react";
import { Icon } from "./Icon";
import { useEffect, useMemo, useRef, useState } from "react";
import { groupMatchesByRoot, type ScopeValue } from "../utils/searchScope";

export interface SearchMatch {
  /** Root the match came from (opening it uses this connection + namespace). */
  connectionId: string;
  namespace: string;
  rootLabel: string;
  docName: string;
  line: number;
  text: string;
}

/** Search state lifted into App so results survive switching sidebar views. */
export interface SearchPanelState {
  query: string;
  onQueryChange: (value: string) => void;
  mask: string;
  onMaskChange: (value: string) => void;
  caseSensitive: boolean;
  onCaseSensitiveChange: (value: boolean) => void;
  onSearch: () => void;
  onCancel: () => void;
  running: boolean;
  status: string;
  results: SearchMatch[];
  onOpenResult: (match: SearchMatch) => void;
  focusToken: number;
  scope: ScopeValue;
  scopeOptions: { value: ScopeValue; label: string }[];
  onScopeChange: (scope: ScopeValue) => void;
  /** True when the last search covered more than one root. */
  showRootHeaders: boolean;
}

interface SearchPanelProps {
  query: string;
  onQueryChange: (value: string) => void;
  mask: string;
  onMaskChange: (value: string) => void;
  caseSensitive: boolean;
  onCaseSensitiveChange: (value: boolean) => void;
  onSearch: () => void;
  onCancel: () => void;
  running: boolean;
  status: string;
  results: SearchMatch[];
  onOpenResult: (match: SearchMatch) => void;
  focusToken: number;
  scope: ScopeValue;
  scopeOptions: { value: ScopeValue; label: string }[];
  onScopeChange: (scope: ScopeValue) => void;
  showRootHeaders: boolean;
  active: boolean;
}

function SearchPanel({
  query,
  onQueryChange,
  mask,
  onMaskChange,
  caseSensitive,
  onCaseSensitiveChange,
  onSearch,
  onCancel,
  running,
  status,
  results,
  onOpenResult,
  focusToken,
  scope,
  scopeOptions,
  onScopeChange,
  showRootHeaders,
  active,
}: SearchPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [classicMode, setClassicMode] = useState(false);
  const [collapsedDocs, setCollapsedDocs] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (focusToken === 0) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusToken]);

  // A fresh search result set should start fully expanded, not carry over collapse state from
  // whatever the previous query happened to leave collapsed.
  useEffect(() => {
    setCollapsedDocs(new Set());
  }, [results]);

  // Root groups (one header each when several roots were searched), each holding its file groups.
  // File groups are keyed "<root>/<doc>" so the same document in two roots collapses independently.
  const rootGroups = useMemo(
    () =>
      groupMatchesByRoot(results).map((root) => {
        const byDoc = new Map<string, SearchMatch[]>();
        for (const match of root.matches) {
          const list = byDoc.get(match.docName);
          if (list) list.push(match);
          else byDoc.set(match.docName, [match]);
        }
        return {
          ...root,
          files: Array.from(byDoc.entries()).map(([docName, matches]) => ({
            key: `${root.key}/${docName}`,
            docName,
            matches,
          })),
        };
      }),
    [results],
  );
  const groups = useMemo(() => rootGroups.flatMap((root) => root.files), [rootGroups]);

  const allCollapsed =
    groups.length > 0 && groups.every((group) => collapsedDocs.has(group.key));

  function toggleGroup(key: string) {
    setCollapsedDocs((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleAllGroups() {
    setCollapsedDocs(allCollapsed ? new Set() : new Set(groups.map((group) => group.key)));
  }

  return (
    <div className="search-panel" style={{ display: active ? "flex" : "none" }}>
      <div className="search-panel-bar">
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && onSearch()}
          placeholder="Pesquisar nos arquivos do escopo…"
        />
        <select
          className="scope-select"
          value={scope}
          onChange={(event) => onScopeChange(event.target.value as ScopeValue)}
          title="Escopo da pesquisa: raiz atual, todas as raízes do workspace ou uma raiz específica"
        >
          {scopeOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <input
          className="search-mask-input"
          value={mask}
          onChange={(event) => onMaskChange(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && onSearch()}
          placeholder="*.cls,*.int (padrão)"
          title="Onde pesquisar: máscaras separadas por vírgula, com * e ?. Ex.: *.cls  ou  Pkg.*.cls,*.int"
        />
        <label className="search-case-toggle" title="Diferenciar maiúsculas de minúsculas">
          <input
            type="checkbox"
            checked={caseSensitive}
            onChange={(event) => onCaseSensitiveChange(event.target.checked)}
          />
          Aa
        </label>
        <label
          className="search-case-toggle"
          title="Lista simples Rotina / Linha / Código, como no Studio"
        >
          <input
            type="checkbox"
            checked={classicMode}
            onChange={(event) => setClassicMode(event.target.checked)}
          />
          Modo clássico
        </label>
        {!classicMode && groups.length > 0 && (
          <button type="button" onClick={toggleAllGroups}>
            {allCollapsed ? "Expandir tudo" : "Recolher tudo"}
          </button>
        )}
        {running && (
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
        )}
        <button type="button" onClick={onSearch} disabled={running || !query.trim()}>
          {running ? "Buscando…" : "Buscar"}
        </button>
      </div>
      {status && <div className="search-panel-status">{status}</div>}
      {classicMode ? (
        <div className="search-panel-results search-classic-results">
          <table className="search-classic-table">
            <thead>
              <tr>
                {showRootHeaders && <th>Raiz</th>}
                <th>Rotina</th>
                <th>Linha</th>
                <th>Código</th>
              </tr>
            </thead>
            <tbody>
              {results.map((match, index) => (
                <tr
                  key={`${match.connectionId}|${match.namespace}|${match.docName}:${match.line}:${index}`}
                  onClick={() => onOpenResult(match)}
                >
                  {showRootHeaders && <td className="search-classic-doc">{match.rootLabel}</td>}
                  <td className="search-classic-doc">{match.docName}</td>
                  <td className="search-classic-line">{match.line}</td>
                  <td className="search-classic-text">{match.text.trim()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="search-panel-results">
          {rootGroups.map((root) => (
            <div key={root.key} className="search-result-root-group">
              {showRootHeaders && (
                <div className="search-result-root" title={root.rootLabel}>
                  {root.rootLabel}{" "}
                  <span className="search-result-count">({root.matches.length})</span>
                </div>
              )}
              {root.files.map((group) => {
                const collapsed = collapsedDocs.has(group.key);
                return (
                  <div key={group.key} className="search-result-group">
                    <div className="search-result-file" onClick={() => toggleGroup(group.key)}>
                      <span className="search-result-chevron">
                        <Icon icon={collapsed ? ChevronRight : ChevronDown} size={12} />
                      </span>
                      <Icon icon={FileText} size={14} />{" "}
                      {group.docName}{" "}
                      <span className="search-result-count">({group.matches.length})</span>
                    </div>
                    {!collapsed &&
                      group.matches.map((match, index) => (
                        <div
                          key={`${match.line}:${index}`}
                          className="search-result-line"
                          onClick={() => onOpenResult(match)}
                        >
                          <span className="search-result-lineno">{match.line}</span>
                          <span className="search-result-text">{match.text.trim()}</span>
                        </div>
                      ))}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default SearchPanel;
