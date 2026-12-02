// "Comparar com…": pure helpers for diffing a document against the same document on another
// workspace root. Fetching and tab handling live in App.tsx.
import type { ScopeRoot } from "./searchScope";

export interface RootRef {
  connectionId: string;
  namespace: string;
}

export interface CompareSource extends RootRef {
  docName?: string;
}

const CODE_EXTENSIONS = new Set([".cls", ".mac", ".inc", ".int"]);

/** True for ObjectScript source documents (the only ones the diff view supports). */
export function isCodeDocument(docName: string | undefined | null): boolean {
  if (!docName) return false;
  const dot = docName.lastIndexOf(".");
  return dot >= 0 && CODE_EXTENSIONS.has(docName.slice(dot).toLowerCase());
}

const sameRoot = (a: RootRef, b: RootRef) => a.connectionId === b.connectionId && a.namespace === b.namespace;

/** Roots the document can be compared against: every workspace root except its own. */
export function compareCandidates(roots: ScopeRoot[], source: RootRef): ScopeRoot[] {
  return roots.filter((root) => !sameRoot(root, source));
}

/** Whether "Comparar com…" is enabled: a code document and at least one other root. */
export function canCompareDocument(source: CompareSource, roots: ScopeRoot[]): boolean {
  return isCodeDocument(source.docName) && compareCandidates(roots, source).length > 0;
}

export function diffTabTitle(docName: string, otherLabel: string): string {
  return `${docName} ↔ ${otherLabel}`;
}

/** Stable id per document + root pair, so re-running the same comparison refreshes one tab. */
export function diffTabId(docName: string, source: RootRef, other: RootRef): string {
  return `diff:${docName}|${source.connectionId}|${source.namespace}|${other.connectionId}|${other.namespace}`;
}

/** Classifies a getDocument failure: the document is missing on that root (vs. auth/network). */
export function isDocumentNotFound(error: unknown): boolean {
  const message =
    typeof error === "string"
      ? error
      : error && typeof (error as { message?: unknown }).message === "string"
        ? (error as { message: string }).message
        : "";
  return /does not exist|n[ãa]o existe|not found|n[ãa]o encontrad|\b404\b|#16005/i.test(message);
}
