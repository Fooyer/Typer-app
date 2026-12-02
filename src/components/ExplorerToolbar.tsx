import { useEffect, useRef, useState } from "react";
import { ChevronsDownUp, Funnel, RefreshCw } from "lucide-react";
import { Icon } from "./Icon";

interface ExplorerToolbarProps {
  filter: string;
  onFilterChange: (value: string) => void;
  showSystemFiles: boolean;
  onShowSystemFilesChange: (value: boolean) => void;
  onCollapseAll: () => void;
  onRefresh: () => void;
}

const SYSTEM_FILES_HINT = "Ens*, CSPX, %*, /csp/, .mac, .inc, .dfi, .x12 e arquivos sem extensão";

/** Filter input plus compact icon buttons above the file tree. The funnel opens a small menu with
 * the "show system files" option; it closes on outside click and Escape. */
export default function ExplorerToolbar({
  filter,
  onFilterChange,
  showSystemFiles,
  onShowSystemFilesChange,
  onCollapseAll,
  onRefresh,
}: ExplorerToolbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  return (
    <div className="explorer-toolbar">
      <input
        value={filter}
        onChange={(event) => onFilterChange(event.target.value)}
        placeholder="Filtro por nome (ex: *.cls)"
      />
      <div className="explorer-toolbar-menu-wrapper" ref={wrapperRef}>
        <button
          type="button"
          className={showSystemFiles ? "active" : undefined}
          onClick={() => setMenuOpen((open) => !open)}
          title="Opções do filtro"
          aria-label="Opções do filtro"
          aria-haspopup="true"
          aria-expanded={menuOpen}
        >
          <Icon icon={Funnel} />
        </button>
        {menuOpen && (
          <div className="explorer-toolbar-menu">
            <label className="show-system-toggle" title={SYSTEM_FILES_HINT}>
              <input
                type="checkbox"
                checked={showSystemFiles}
                onChange={(event) => onShowSystemFilesChange(event.target.checked)}
              />
              Mostrar arquivos do sistema
            </label>
          </div>
        )}
      </div>
      <button type="button" onClick={onCollapseAll} title="Recolher tudo" aria-label="Recolher tudo">
        <Icon icon={ChevronsDownUp} />
      </button>
      <button type="button" onClick={onRefresh} title="Atualizar" aria-label="Atualizar">
        <Icon icon={RefreshCw} />
      </button>
    </div>
  );
}
