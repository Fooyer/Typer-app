// Parse and serialize the XML body of a `Storage Name { ... }` UDL member.
//
// The body is a flat list of top-level XML elements. Simple elements (`<DataLocation>^X</DataLocation>`)
// become `fields`, `<Data name="...">` nodes become `data`, and everything else (`<SQLMap>`,
// `<Property>`, `<Index>`, comments, unknown structures) is kept verbatim in `raw`, so an untouched
// storage always serializes back to identical text.
import { parseUdlClass, type UdlMember } from "./udlClass";

export interface StorageDataValue {
  name: string;
  value: string;
}

export interface StorageData {
  name: string;
  attribute?: string;
  structure?: string;
  subscript?: string;
  values: StorageDataValue[];
  /** Original XML and its content signature: reused as-is while the node stays unchanged. */
  _raw?: string;
  _sig?: string;
}

export interface StorageModel {
  fields: Record<string, string>;
  data: StorageData[];
  /** Opaque top-level blocks, verbatim. */
  raw: string[];
  /** Original element order as tokens (`d:<name>`, `f:<key>`, `r:<index>`). */
  order?: string[];
  /** Original XML of each simple field, reused while its value is unchanged. */
  fieldRaw?: Record<string, { value: string; full: string }>;
}

interface XmlEl {
  name: string; // "#comment" / "#text" for non-elements
  attrs: string;
  inner: string;
  raw: string;
  isElement: boolean;
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

export function encodeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const OPEN_TAG = /<([A-Za-z_][\w.:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/y;

function scanElements(xml: string): XmlEl[] {
  const out: XmlEl[] = [];
  let pos = 0;
  while (pos < xml.length) {
    while (pos < xml.length && /\s/.test(xml[pos])) pos++;
    if (pos >= xml.length) break;
    if (xml.startsWith("<!--", pos)) {
      const end = xml.indexOf("-->", pos);
      const stop = end === -1 ? xml.length : end + 3;
      out.push({ name: "#comment", attrs: "", inner: "", raw: xml.slice(pos, stop), isElement: false });
      pos = stop;
      continue;
    }
    OPEN_TAG.lastIndex = pos;
    const m = xml[pos] === "<" ? OPEN_TAG.exec(xml) : null;
    if (!m) {
      let stop = xml.indexOf("<", pos + 1);
      if (stop === -1) stop = xml.length;
      out.push({ name: "#text", attrs: "", inner: "", raw: xml.slice(pos, stop).trimEnd(), isElement: false });
      pos = stop;
      continue;
    }
    const name = m[1];
    const openEnd = pos + m[0].length;
    if (m[3] === "/") {
      out.push({ name, attrs: m[2], inner: "", raw: xml.slice(pos, openEnd), isElement: true });
      pos = openEnd;
      continue;
    }
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`<(/?)${esc}(?=[\\s>/])((?:[^>"']|"[^"]*"|'[^']*')*)>`, "g");
    re.lastIndex = openEnd;
    let depth = 1;
    let closeStart = -1;
    let closeEnd = -1;
    let t: RegExpExecArray | null;
    while ((t = re.exec(xml))) {
      if (t[1] === "/") depth--;
      else if (!t[2].endsWith("/")) depth++;
      if (depth === 0) {
        closeStart = t.index;
        closeEnd = t.index + t[0].length;
        break;
      }
    }
    if (closeStart === -1) {
      // Unclosed element: keep the opening tag as opaque text and carry on.
      out.push({ name: "#text", attrs: "", inner: "", raw: xml.slice(pos, openEnd), isElement: false });
      pos = openEnd;
      continue;
    }
    out.push({
      name,
      attrs: m[2],
      inner: xml.slice(openEnd, closeStart),
      raw: xml.slice(pos, closeEnd),
      isElement: true,
    });
    pos = closeEnd;
  }
  return out;
}

function nameAttr(attrs: string): string | null {
  if (attrs.replace(/\s*name\s*=\s*"[^"]*"\s*/, "").trim() !== "") return null;
  const m = /name\s*=\s*"([^"]*)"/.exec(attrs);
  return m ? decodeXml(m[1]) : null;
}

const isPlainText = (inner: string) => !inner.includes("<");

function dataSig(d: StorageData): string {
  return JSON.stringify([d.name, d.attribute, d.structure, d.subscript, d.values.map((v) => [v.name, v.value])]);
}

function parseData(el: XmlEl): StorageData | null {
  const name = nameAttr(el.attrs);
  if (name === null) return null;
  const data: StorageData = { name, values: [] };
  for (const child of scanElements(el.inner)) {
    if (!child.isElement) return null;
    if (child.name === "Attribute" || child.name === "Structure" || child.name === "Subscript") {
      const key = child.name.toLowerCase() as "attribute" | "structure" | "subscript";
      if (child.attrs.trim() || !isPlainText(child.inner) || data[key] !== undefined) return null;
      data[key] = decodeXml(child.inner);
    } else if (child.name === "Value") {
      const vName = nameAttr(child.attrs);
      const inner = scanElements(child.inner);
      if (vName === null || inner.length !== 1 || inner[0].name !== "Value" || !isPlainText(inner[0].inner)) return null;
      if (inner[0].attrs.trim()) return null;
      data.values.push({ name: vName, value: decodeXml(inner[0].inner) });
    } else {
      return null;
    }
  }
  data._raw = el.raw;
  data._sig = dataSig(data);
  return data;
}

export function parseStorageBody(body: string): StorageModel {
  const model: StorageModel = { fields: {}, data: [], raw: [], order: [], fieldRaw: {} };
  for (const el of scanElements(body)) {
    if (el.isElement && el.name === "Data") {
      const d = parseData(el);
      if (d && !model.data.some((x) => x.name === d.name)) {
        model.data.push(d);
        model.order!.push(`d:${d.name}`);
        continue;
      }
    } else if (
      el.isElement &&
      el.name !== "Data" &&
      !(el.name in model.fields) &&
      el.attrs.trim() === "" &&
      isPlainText(el.inner)
    ) {
      const value = decodeXml(el.inner);
      model.fields[el.name] = value;
      model.fieldRaw![el.name] = { value, full: el.raw };
      model.order!.push(`f:${el.name}`);
      continue;
    }
    model.order!.push(`r:${model.raw.length}`);
    model.raw.push(el.raw);
  }
  return model;
}

function serializeData(d: StorageData): string {
  if (d._raw !== undefined && d._sig === dataSig(d)) return d._raw;
  const lines = [`<Data name="${encodeXml(d.name).replace(/"/g, "&quot;")}">`];
  if (d.attribute !== undefined) lines.push(`<Attribute>${encodeXml(d.attribute)}</Attribute>`);
  if (d.structure !== undefined) lines.push(`<Structure>${encodeXml(d.structure)}</Structure>`);
  if (d.subscript !== undefined) lines.push(`<Subscript>${encodeXml(d.subscript)}</Subscript>`);
  for (const v of d.values) {
    lines.push(`<Value name="${encodeXml(v.name).replace(/"/g, "&quot;")}">`);
    lines.push(`<Value>${encodeXml(v.value)}</Value>`);
    lines.push("</Value>");
  }
  lines.push("</Data>");
  return lines.join("\n");
}

function rawTagName(xml: string): string {
  const m = /^<\s*([\w.:-]+)/.exec(xml);
  return m ? m[1] : "~";
}

/** Serializes the model to the text between the member's `{` and `}` (no trailing newline). */
export function serializeStorageBody(model: StorageModel): string {
  const texts = new Map<string, string>();
  for (const d of model.data) texts.set(`d:${d.name}`, serializeData(d));
  for (const [key, value] of Object.entries(model.fields)) {
    const original = model.fieldRaw?.[key];
    if (original && original.value === value) texts.set(`f:${key}`, original.full);
    else if (value !== undefined && value !== "") texts.set(`f:${key}`, `<${key}>${encodeXml(value)}</${key}>`);
  }
  model.raw.forEach((xml, i) => texts.set(`r:${i}`, xml));

  let tokens: string[];
  if (model.order) {
    tokens = model.order.filter((t) => texts.has(t));
    const seen = new Set(tokens);
    for (const d of model.data) {
      const t = `d:${d.name}`;
      if (seen.has(t)) continue;
      let at = -1;
      tokens.forEach((x, i) => {
        if (x.startsWith("d:")) at = i;
      });
      tokens.splice(at + 1, 0, t);
      seen.add(t);
    }
    for (const key of Object.keys(model.fields).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))) {
      const t = `f:${key}`;
      if (seen.has(t) || !texts.has(t)) continue;
      const lower = key.toLowerCase();
      let at = tokens.findIndex((x) => x.startsWith("f:") && x.slice(2).toLowerCase() > lower);
      if (at === -1) {
        at = tokens.length;
        for (let i = tokens.length - 1; i >= 0; i--) {
          if (tokens[i].startsWith("f:")) {
            at = i + 1;
            break;
          }
        }
      }
      tokens.splice(at, 0, t);
      seen.add(t);
    }
    model.raw.forEach((_, i) => {
      if (!seen.has(`r:${i}`)) tokens.push(`r:${i}`);
    });
  } else {
    const named: { t: string; n: string }[] = [];
    for (const key of Object.keys(model.fields)) if (texts.has(`f:${key}`)) named.push({ t: `f:${key}`, n: key.toLowerCase() });
    model.raw.forEach((xml, i) => named.push({ t: `r:${i}`, n: rawTagName(xml).toLowerCase() }));
    named.sort((a, b) => (a.n < b.n ? -1 : a.n > b.n ? 1 : 0));
    tokens = [...model.data.map((d) => `d:${d.name}`), ...named.map((x) => x.t)];
  }
  return tokens.map((t) => texts.get(t)!).join("\n");
}

function splitLines(text: string): string[] {
  return text.split(/\r?\n/);
}

/** Reads the body of a Storage member out of the full class text. */
export function parseStorageMember(text: string, member: UdlMember): StorageModel | null {
  if (member.kind !== "Storage" || !member.hasBody || member.bodyStartLine === undefined) return null;
  const lines = splitLines(text);
  if (member.endLine - 1 >= lines.length) return null;
  return parseStorageBody(lines.slice(member.bodyStartLine, member.endLine - 1).join("\n"));
}

export interface StorageEdit {
  startLine: number;
  endLine: number;
  /** Replacement for the lines `startLine..endLine` (1-based, inclusive), `\n` separated. */
  text: string;
}

/**
 * Replaces only the body lines between `{` and `}` of the Storage member. Returns null when
 * `member` no longer matches `text`. With an empty body the edit replaces the `}` line and
 * re-emits it after the new content.
 */
export function computeStorageEdit(text: string, member: UdlMember, model: StorageModel): StorageEdit | null {
  if (member.kind !== "Storage" || !member.hasBody || member.bodyStartLine === undefined) return null;
  const fresh = parseUdlClass(text).members.find(
    (m) => m.startLine === member.startLine && m.kind === "Storage" && m.name === member.name,
  );
  if (!fresh || fresh.endLine !== member.endLine || fresh.bodyStartLine !== member.bodyStartLine) return null;
  if (member.endLine <= member.bodyStartLine) return null; // `{ }` on one line
  const body = serializeStorageBody(model);
  const lines = splitLines(text);
  if (!/^\}\s*$/.test(lines[member.endLine - 1] ?? "")) return null;
  if (member.endLine - member.bodyStartLine === 1) {
    return { startLine: member.endLine, endLine: member.endLine, text: body ? `${body}\n}` : "}" };
  }
  return { startLine: member.bodyStartLine + 1, endLine: member.endLine - 1, text: body };
}

// --- raw block helpers (SQL Storage Map dialog) ---

/** Returns null when `xml` is a single well-formed-looking element (comments allowed), else a message. */
export function validateXmlBlock(xml: string): string | null {
  const src = xml.trim();
  if (!src) return "O bloco está vazio.";
  const stack: string[] = [];
  let roots = 0;
  let pos = 0;
  while (pos < src.length) {
    if (src.startsWith("<!--", pos)) {
      const end = src.indexOf("-->", pos);
      if (end === -1) return "Comentário XML não fechado.";
      pos = end + 3;
      continue;
    }
    if (src[pos] === "<") {
      const close = /^<\/\s*([\w.:-]+)\s*>/.exec(src.slice(pos));
      if (close) {
        const top = stack.pop();
        if (top !== close[1]) return `Tag de fechamento </${close[1]}> inesperada${top ? ` (esperado </${top}>)` : ""}.`;
        pos += close[0].length;
        continue;
      }
      OPEN_TAG.lastIndex = pos;
      const m = OPEN_TAG.exec(src);
      if (!m) return "Tag XML malformada.";
      if (stack.length === 0) {
        roots++;
        if (roots > 1) return "Use um único elemento raiz por bloco.";
      }
      if (m[3] !== "/") stack.push(m[1]);
      pos += m[0].length;
      continue;
    }
    if (stack.length === 0 && src[pos].trim() !== "") return "Texto fora do elemento raiz.";
    pos++;
  }
  if (stack.length > 0) return `Tag <${stack[stack.length - 1]}> não fechada.`;
  return roots === 0 ? "Nenhum elemento encontrado." : null;
}

/**
 * Replaces (string) or removes (null) raw blocks by index and appends new ones, keeping the order
 * of everything else. Returns a new model.
 */
export function replaceRawBlocks(
  model: StorageModel,
  edits: Map<number, string | null>,
  append: string[] = [],
): StorageModel {
  const mapping = new Map<number, number>();
  const raw: string[] = [];
  model.raw.forEach((xml, i) => {
    const edit = edits.get(i);
    if (edit === null) return;
    mapping.set(i, raw.length);
    raw.push(edit === undefined ? xml : edit);
  });
  const added = append.map((xml) => {
    raw.push(xml);
    return raw.length - 1;
  });
  const order = model.order
    ?.map((t) => {
      if (!t.startsWith("r:")) return t;
      const next = mapping.get(Number(t.slice(2)));
      return next === undefined ? null : `r:${next}`;
    })
    .filter((t): t is string => t !== null);
  if (order) for (const i of added) order.push(`r:${i}`);
  return { ...model, raw, ...(order ? { order } : {}) };
}

// --- storage creation (New Storage wizard) ---

export interface StorageLocations {
  dataLocation: string;
  indexLocation: string;
  idLocation: string;
}

export function defaultStorageLocations(className: string): StorageLocations {
  return {
    dataLocation: `^${className}D`,
    indexLocation: `^${className}I`,
    idLocation: `^${className}D`,
  };
}

/** Null when `name` is a valid, unused storage name; otherwise the message to show. */
export function validateStorageName(name: string, existing: string[]): string | null {
  const n = name.trim();
  if (!n) return "O nome do Storage é obrigatório.";
  if (!/^[A-Za-z%][A-Za-z0-9_]*$/.test(n)) return "Nome inválido: use letras, números e _, começando por letra.";
  if (existing.some((e) => e.toLowerCase() === n.toLowerCase())) return "Já existe um Storage com esse nome.";
  return null;
}

export interface NewStorageOptions {
  name: string;
  kind: "persistent" | "sql" | "custom";
  customClass?: string;
  description?: string;
  dataLocation?: string;
  indexLocation?: string;
  idLocation?: string;
}

/**
 * Edit that inserts a new `Storage` member just before the class's closing `}` (the last line that
 * is exactly `}`). Null when the class has no such line.
 */
export function computeInsertStorage(text: string, className: string, opts: NewStorageOptions): StorageEdit | null {
  const lines = splitLines(text);
  let closing = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^\}\s*$/.test(lines[i])) {
      closing = i;
      break;
    }
  }
  if (closing <= 0) return null;
  const defaults = defaultStorageLocations(className);
  const shortName = className.slice(className.lastIndexOf(".") + 1);
  const fields: Record<string, string> = {};
  if (opts.kind === "persistent") {
    fields.DataLocation = opts.dataLocation?.trim() || defaults.dataLocation;
    fields.DefaultData = `${shortName}DefaultData`;
    fields.IdLocation = opts.idLocation?.trim() || defaults.idLocation;
    fields.IndexLocation = opts.indexLocation?.trim() || defaults.indexLocation;
    fields.StreamLocation = `^${className}S`;
    fields.Type = "%Storage.Persistent";
  } else if (opts.kind === "sql") {
    fields.Type = "%Storage.SQL";
  } else {
    fields.Type = opts.customClass?.trim() || "%Storage.Persistent";
  }
  const body = serializeStorageBody({ fields, data: [], raw: [] });
  const out: string[] = [];
  if (closing > 0 && lines[closing - 1].trim() !== "") out.push("");
  for (const d of (opts.description ?? "").split(/\r?\n/)) if (d.trim()) out.push(`/// ${d.trim()}`);
  out.push(`Storage ${opts.name.trim()}`, "{", body, "}", "", "}");
  return { startLine: closing + 1, endLine: closing + 1, text: out.join("\n") };
}
