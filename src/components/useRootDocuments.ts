import { useCallback, useEffect, useRef, useState } from "react";
import type { AtelierDocNameEntry } from "../platform/types";
import type { LogLevel } from "./OutputPanel";
import { classSourceKey, clearKnownClassesFor, setKnownClassesFor } from "../monaco/classIndex";
import { classIndexNames } from "../utils/rootDocuments";

export interface RootDocuments {
  documents: AtelierDocNameEntry[];
  loading: boolean;
  /** Message of the last failed load; null after a successful one. */
  error: string | null;
  /** Lists the root's documents again. Resolves once the list (or the error) is in state. */
  reload: () => Promise<void>;
}

/** Documents of one root (connection + namespace): loads them when the root changes, exposes
 * `reload`, and keeps the editor's class index in sync. The previous list stays visible while a new
 * namespace loads; it is cleared only on failure. */
export function useRootDocuments(
  connectionId: string,
  namespace: string,
  onLog: (message: string, level?: LogLevel) => void,
  onSettled?: () => void,
): RootDocuments {
  const [documents, setDocuments] = useState<AtelierDocNameEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onLogRef = useRef(onLog);
  onLogRef.current = onLog;
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  const requestRef = useRef(0);
  const loadedKeyRef = useRef<string | null>(null);
  const indexKeyRef = useRef<string | null>(null);

  const reload = useCallback(async () => {
    const request = ++requestRef.current;
    const log = (message: string, level?: LogLevel) => onLogRef.current(message, level);
    setLoading(true);
    log(`Listando arquivos em ${namespace}…`);
    try {
      const docs = await window.electronAPI.atelier.listDocuments(connectionId, namespace);
      if (request !== requestRef.current) return;
      setDocuments(docs);
      setError(null);
      const sourceKey = classSourceKey(connectionId, namespace);
      if (indexKeyRef.current === sourceKey) setKnownClassesFor(sourceKey, classIndexNames(docs));
      log(
        docs.length
          ? `${docs.length} arquivo(s) encontrado(s) em ${namespace}.`
          : `Nenhum arquivo encontrado em ${namespace}.`,
      );
    } catch (err) {
      if (request !== requestRef.current) return;
      const message = (err as Error).message;
      log(`Erro ao listar arquivos: ${message}`, "error");
      setDocuments([]);
      setError(message);
    }
    setLoading(false);
    onSettledRef.current?.();
  }, [connectionId, namespace]);

  // This root's contribution to the editor's class index goes away with the root (or its namespace).
  // `indexKeyRef` is set only while mounted, so a load finishing after the cleanup can't re-add them.
  useEffect(() => {
    const sourceKey = classSourceKey(connectionId, namespace);
    indexKeyRef.current = sourceKey;
    return () => {
      indexKeyRef.current = null;
      clearKnownClassesFor(sourceKey);
    };
  }, [connectionId, namespace]);

  useEffect(() => {
    // StrictMode re-runs effects on mount; the key guard keeps that from listing twice.
    const key = `${connectionId}|${namespace}`;
    if (loadedKeyRef.current === key) return;
    loadedKeyRef.current = key;
    void reload();
  }, [connectionId, namespace, reload]);

  return { documents, loading, error, reload };
}
