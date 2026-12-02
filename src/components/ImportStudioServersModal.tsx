import { useEffect, useState } from "react";
import {
  markExistingDrafts,
  serversFromRegistryOutputs,
  toConnectionDraft,
  type MarkedDraft,
} from "../utils/studioServers";

interface ImportStudioServersModalProps {
  /** Called after profiles were created so the caller can refresh its list. */
  onImported: (count: number) => void | Promise<void>;
  onClose: () => void;
  onLog: (message: string, level?: "info" | "warn" | "error" | "success") => void;
}

type Phase =
  | { kind: "loading" }
  | { kind: "message"; text: string }
  | { kind: "review" }
  | { kind: "saving" };

function ImportStudioServersModal({ onImported, onClose, onLog }: ImportStudioServersModalProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [drafts, setDrafts] = useState<MarkedDraft[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [dumps, profiles] = await Promise.all([
          window.electronAPI.studio.listRegistryServers(),
          window.electronAPI.connections.list(),
        ]);
        if (cancelled) return;
        const servers = serversFromRegistryOutputs(dumps);
        if (servers.length === 0) {
          setPhase({ kind: "message", text: "Nenhum servidor do Studio encontrado no registro." });
          return;
        }
        const marked = markExistingDrafts(servers.map(toConnectionDraft), profiles);
        setDrafts(marked);
        setSelected(new Set(marked.flatMap((d, i) => (d.exists ? [] : [i]))));
        setPhase({ kind: "review" });
      } catch (error) {
        if (!cancelled) setPhase({ kind: "message", text: `Falha ao ler o registro: ${(error as Error).message}` });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function toggle(index: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  async function runImport() {
    const chosen = drafts.filter((_, i) => selected.has(i));
    if (chosen.length === 0) return;
    setPhase({ kind: "saving" });
    let ok = 0;
    for (const d of chosen) {
      try {
        // No password: the user fills it in later (editing the connection).
        await window.electronAPI.connections.save(
          {
            name: d.name,
            host: d.host,
            port: d.port,
            https: d.https,
            pathPrefix: d.pathPrefix || undefined,
            username: "_SYSTEM",
            namespace: "USER",
          },
          undefined,
        );
        ok++;
      } catch (error) {
        onLog(`Erro ao criar a conexão "${d.name}": ${(error as Error).message}`, "error");
      }
    }
    onLog(`${ok} conexão(ões) importada(s) do Studio. Edite cada uma para informar a senha.`, ok > 0 ? "success" : "warn");
    await onImported(ok);
    onClose();
  }

  const busy = phase.kind === "saving";

  return (
    <div
      className="modal-overlay"
      onClick={() => !busy && onClose()}
      onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}
    >
      <div className="modal export-classes-modal" role="dialog" onClick={(e) => e.stopPropagation()} style={{ width: 600 }}>
        <h4>Importar servidores do Studio</h4>

        {phase.kind === "loading" && <p className="confirm-detail">Lendo o registro do Windows…</p>}
        {phase.kind === "message" && <p className="confirm-detail">{phase.text}</p>}
        {phase.kind === "saving" && <p className="confirm-detail">Criando conexões…</p>}

        {phase.kind === "review" && (
          <>
            <p className="confirm-detail">
              As conexões são criadas sem senha, com usuário _SYSTEM e namespace USER. Edite cada uma depois para
              ajustar.
            </p>
            <ul style={{ listStyle: "none", margin: "6px 0 0", padding: 0, maxHeight: 320, overflowY: "auto", fontSize: 12 }}>
              {drafts.map((d, i) => (
                <li
                  key={`${d.name}#${i}`}
                  style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 4px", cursor: "pointer" }}
                  onClick={() => toggle(i)}
                >
                  <input type="checkbox" checked={selected.has(i)} readOnly style={{ width: "auto", margin: 0 }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <strong>{d.name}</strong>
                    <span style={{ opacity: 0.7 }}>
                      {" "}
                      {d.https ? "https" : "http"}://{d.host}:{d.port}
                      {d.pathPrefix}
                    </span>
                  </span>
                  {d.portUnknown && (
                    <span style={{ color: "#e5c07b" }} title="O registro não informa a porta do servidor web; usando 52773.">
                      porta web desconhecida
                    </span>
                  )}
                  {d.exists && <span style={{ color: "#e5c07b" }}>já existe</span>}
                </li>
              ))}
            </ul>
            <div style={{ fontSize: 12, opacity: 0.8, marginTop: 4 }}>
              {selected.size} de {drafts.length} selecionado(s)
            </div>
          </>
        )}

        <div className="modal-actions">
          {phase.kind === "review" ? (
            <>
              <button type="button" onClick={onClose}>
                Cancelar
              </button>
              <button type="button" disabled={selected.size === 0} onClick={() => void runImport()}>
                Criar conexões ({selected.size})
              </button>
            </>
          ) : (
            <button type="button" disabled={busy} onClick={onClose}>
              Fechar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default ImportStudioServersModal;
