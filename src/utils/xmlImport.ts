// Pure helpers for "Importar XML…": path building, API gate and defensive parsing of the Atelier
// cvt/xml/doc response (the shape varies between server versions).

export interface XmlImportDoc {
  name: string;
  lines: string[];
}

export interface ParsedXmlImport {
  docs: XmlImportDoc[];
  errors: string[];
}

export const XML_IMPORT_MIN_API = 7;

export function isXmlImportSupported(api: number | undefined): boolean {
  return typeof api === "number" && api >= XML_IMPORT_MIN_API;
}

/** The Rust side does not add the connection's pathPrefix, so it is prepended here. */
export function buildXmlImportPath(pathPrefix: string | undefined, namespace: string): string {
  const trimmed = (pathPrefix ?? "").trim().replace(/^\/+|\/+$/g, "").replace(/\/{2,}/g, "/");
  const prefix = trimmed ? `/${trimmed}` : "";
  return `${prefix}/api/atelier/v${XML_IMPORT_MIN_API}/${encodeURIComponent(namespace)}/cvt/xml/doc`;
}

export function summarizeImport(ok: number, failed: number): string {
  return `${ok} importados, ${failed} com erro`;
}

function errorText(entry: unknown): string {
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object") {
    const rec = entry as Record<string, unknown>;
    if (typeof rec.error === "string") return rec.error;
    if (typeof rec.message === "string") return rec.message;
  }
  return JSON.stringify(entry);
}

function toLines(content: unknown): string[] | null {
  if (typeof content === "string") return content.split(/\r?\n/);
  if (Array.isArray(content) && content.every((l) => typeof l === "string")) return content as string[];
  return null;
}

function collectDocs(node: unknown, out: XmlImportDoc[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectDocs(item, out);
    return;
  }
  if (!node || typeof node !== "object") return;
  const rec = node as Record<string, unknown>;
  if (typeof rec.name === "string" && rec.name) {
    const lines = toLines(rec.content);
    if (lines) out.push({ name: rec.name, lines });
    return;
  }
  // Wrapper: either { content: [...] } or { docs/documents: [...] }.
  for (const key of ["content", "documents", "docs"]) {
    if (key in rec) collectDocs(rec[key], out);
  }
}

export function parseXmlImportResponse(body: string): ParsedXmlImport {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { docs: [], errors: ["Resposta do servidor não é um JSON válido."] };
  }
  if (!json || typeof json !== "object") return { docs: [], errors: ["Resposta do servidor inesperada."] };
  const root = json as Record<string, unknown>;
  const errors: string[] = [];
  const status = root.status as Record<string, unknown> | undefined;
  if (status && typeof status === "object") {
    if (Array.isArray(status.errors)) errors.push(...status.errors.map(errorText));
    if (errors.length === 0 && typeof status.summary === "string" && status.summary) {
      errors.push(status.summary);
    }
  }
  const docs: XmlImportDoc[] = [];
  collectDocs(root.result, docs);
  return { docs, errors };
}
