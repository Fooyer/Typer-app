import { useEffect, useMemo, useState } from "react";
import {
  buildXmlImportPath,
  isXmlImportSupported,
  parseXmlImportResponse,
  summarizeImport,
  type XmlImportDoc,
} from "../utils/xmlImport";

export interface ImportXmlFile {
  name: string;
  text: string;
}

interface ImportXmlModalProps {
  connectionId: string;
  namespace: string;
  /** Human label of the target root (connection + namespace). */
  rootLabel: string;
  files: ImportXmlFile[];
  appendLog: (message: string, level?: "info" | "warn" | "error") => void;
  /** Called after documents were saved so the caller can refresh the root's explorer. */
  onImported: () => void;
  onClose: () => void;
}

interface FoundDoc extends XmlImportDoc {
  key: string;
  file: string;
}

type Phase =
  | { kind: "loading" }
  | { kind: "message"; text: string }
  | { kind: "review" }
  | { kind: "importing"; done: number; total: number }
  | { kind: "done"; summary: string };

function ImportXmlModal({ connectionId, namespace, rootLabel, files, appendLog, onImported, onClose }: ImportXmlModalProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [docs, setDocs] = useState<FoundDoc[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [existing, setExisting] = useState<Set<string> | null>(null);
  const [fileErrors, setFileErrors] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const api = window.electronAPI.atelier;
      try {
        const info = await api.test(connectionId);
        if (cancelled) return;
        if (!isXmlImportSupported(info.api)) {
          setPhase({
            kind: "message",
            text: `A API Atelier deste servidor é v${info.api}. A importação de XML exige a API v7 ou superior (em geral, versões recentes do IRIS, como 2023.2 ou mais novas).`,
          });
          return;
        }
        const profile = (await window.electronAPI.connections.list()).find((p) => p.id === connectionId);
        const path = buildXmlImportPath(profile?.pathPrefix, namespace);
        const found: FoundDoc[] = [];
        const errors: string[] = [];
        for (const file of files) {
          try {
            const res = await api.callRoute(connectionId, path, "POST", { "Content-Type": "application/xml" }, file.text);
            if (res.status < 200 || res.status >= 300) {
              errors.push(`${file.name}: HTTP ${res.status} ${res.statusText}`.trim());
              continue;
            }
            const parsed = parseXmlImportResponse(res.body);
            parsed.errors.forEach((e) => errors.push(`${file.name}: ${e}`));
            parsed.docs.forEach((d, i) => found.push({ ...d, file: file.name, key: `${file.name}#${i}#${d.name}` }));
          } catch (error) {
            errors.push(`${file.name}: ${(error as Error).message}`);
          }
        }
        if (cancelled) return;
        errors.forEach((e) => appendLog(`Importar XML: ${e}`, "error"));
        setFileErrors(errors);
        if (found.length === 0) {
          setPhase({
            kind: "message",
            text: errors.length ? "Nenhum documento pôde ser lido dos arquivos XML." : "Os arquivos XML não contêm documentos.",
          });
          return;
        }
        setDocs(found);
        setSelected(new Set(found.map((d) => d.key)));
        setPhase({ kind: "review" });
        // Best effort: tells which documents already exist (overwrite warning per row).
        api
          .listDocuments(connectionId, namespace, true)
          .then((list) => !cancelled && setExisting(new Set(list.map((e) => e.name))))
          .catch(() => undefined);
      } catch (error) {
        if (!cancelled) setPhase({ kind: "message", text: `Falha ao consultar o servidor: ${(error as Error).message}` });
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const overwriteCount = useMemo(
    () => (existing ? docs.filter((d) => selected.has(d.key) && existing.has(d.name)).length : 0),
    [docs, selected, existing],
  );

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function runImport() {
    const chosen = docs.filter((d) => selected.has(d.key));
    if (chosen.length === 0) return;
    const api = window.electronAPI.atelier;
    let ok = 0;
    let failed = 0;
    const saved: string[] = [];
    appendLog(`Importando ${chosen.length} documento(s) para ${rootLabel}…`);
    for (let i = 0; i < chosen.length; i++) {
      setPhase({ kind: "importing", done: i, total: chosen.length });
      const doc = chosen[i];
      try {
        await api.saveDocument(connectionId, namespace, doc.name, doc.lines);
        appendLog(`Importado: ${doc.name}`);
        saved.push(doc.name);
        ok++;
      } catch (error) {
        failed++;
        appendLog(`Erro ao importar ${doc.name}: ${(error as Error).message}`, "error");
      }
    }
    if (saved.length > 0) {
      try {
        appendLog(`Compilando ${saved.length} documento(s)…`);
        const output = await api.compile(connectionId, namespace, saved);
        output.forEach((line) => appendLog(line, "info"));
      } catch (error) {
        appendLog(`Erro ao compilar: ${(error as Error).message}`, "error");
      }
      onImported();
    }
    const summary = summarizeImport(ok, failed);
    appendLog(`Importar XML: ${summary}.`, failed > 0 ? "warn" : "info");
    setPhase({ kind: "done", summary });
  }

  const busy = phase.kind === "importing";

  return (
    <div
      className="modal-overlay"
      onClick={() => !busy && onClose()}
      onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}
    >
      <div className="modal export-classes-modal" role="dialog" onClick={(e) => e.stopPropagation()} style={{ width: 560 }}>
        <h4>Importar XML</h4>
        <p className="confirm-detail">Destino: {rootLabel}</p>

        {phase.kind === "loading" && <p className="confirm-detail">Lendo {files.length} arquivo(s) no servidor…</p>}
        {phase.kind === "message" && <p className="confirm-detail">{phase.text}</p>}
        {phase.kind === "importing" && (
          <p className="confirm-detail">
            Importando… {phase.done}/{phase.total}
          </p>
        )}
        {phase.kind === "done" && <p className="confirm-detail">{phase.summary}.</p>}

        {phase.kind === "review" && (
          <>
            <p className="confirm-detail">
              Atenção: documentos que já existem no servidor serão sobrescritos.
              {existing && overwriteCount > 0 && ` ${overwriteCount} selecionado(s) já existem.`}
            </p>
            {fileErrors.length > 0 && <p className="confirm-detail">Avisos: {fileErrors.join(" | ")}</p>}
            <ul style={{ listStyle: "none", margin: "6px 0 0", padding: 0, maxHeight: 320, overflowY: "auto", fontSize: 12 }}>
              {docs.map((d) => (
                <li
                  key={d.key}
                  style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 4px", cursor: "pointer" }}
                  onClick={() => toggle(d.key)}
                >
                  <input type="checkbox" checked={selected.has(d.key)} readOnly style={{ width: "auto", margin: 0 }} />
                  <span style={{ flex: 1, minWidth: 0 }}>{d.name}</span>
                  <span style={{ opacity: 0.6 }}>{d.file}</span>
                  {existing?.has(d.name) && <span style={{ color: "#e5c07b" }}>já existe</span>}
                </li>
              ))}
            </ul>
            <div style={{ fontSize: 12, opacity: 0.8, marginTop: 4 }}>
              {selected.size} de {docs.length} selecionado(s)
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
                Importar e compilar ({selected.size})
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

export default ImportXmlModal;
