// Parses `reg query <key> /s` output for the InterSystems Studio server list (HKLM/HKCU
// ...\Intersystems\Cache\Servers) and maps it to connection drafts. The Rust side only returns the
// raw stdout; everything else lives here so it can be unit-tested.

export const DEFAULT_WEB_PORT = 52773;

export interface RegKey {
  path: string;
  /** Value name -> data (REG_DWORD already converted to a decimal string). */
  values: Record<string, string>;
}

export interface StudioServer {
  name: string;
  host: string;
  webPort?: number;
  superserverPort?: number;
  pathPrefix?: string;
  https?: boolean;
}

export interface ConnectionDraft {
  name: string;
  host: string;
  port: number;
  pathPrefix: string;
  https: boolean;
  /** True when the registry had no web port, so `port` is just the default guess. */
  portUnknown: boolean;
}

export interface MarkedDraft extends ConnectionDraft {
  exists: boolean;
}

const VALUE_LINE = /^\s+(.+?)\s{4}(REG_[A-Z_]+)(?:\s{4}(.*))?$/;
const VALUE_LINE_NO_DATA = /^\s+(.+?)\s{4}(REG_[A-Z_]+)\s*$/;

export function parseRegQueryOutput(output: string): RegKey[] {
  const keys: RegKey[] = [];
  let current: RegKey | null = null;
  for (const raw of output.split(/\r?\n/)) {
    if (raw.trim() === "") continue;
    if (/^HK/i.test(raw)) {
      current = { path: raw.trim(), values: {} };
      keys.push(current);
      continue;
    }
    if (!current) continue;
    const m = VALUE_LINE.exec(raw) ?? VALUE_LINE_NO_DATA.exec(raw);
    if (!m) continue;
    const [, name, type, data = ""] = m;
    let value = data.trim();
    if (type === "REG_DWORD" || type === "REG_QWORD") {
      const n = /^0x[0-9a-f]+$/i.test(value) ? parseInt(value, 16) : Number(value);
      value = Number.isFinite(n) ? String(n) : value;
    }
    current.values[name] = value;
  }
  return keys;
}

/** Looks a value up ignoring case, spaces and underscores in the name; tries each candidate in order. */
function pick(values: Record<string, string>, ...names: string[]): string | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/[\s_]/g, "");
  const index = new Map(Object.entries(values).map(([k, v]) => [norm(k), v]));
  for (const name of names) {
    const v = index.get(norm(name));
    if (v !== undefined && v.trim() !== "") return v.trim();
  }
  return undefined;
}

function toPort(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : undefined;
}

function normalizePrefix(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim().replace(/^\/+|\/+$/g, "");
  return trimmed ? `/${trimmed}` : undefined;
}

function toBool(value: string | undefined): boolean | undefined {
  if (value === undefined) return undefined;
  const v = value.toLowerCase();
  if (v === "1" || v === "true" || v === "yes" || v.startsWith("https")) return true;
  if (v === "0" || v === "false" || v === "no" || v.startsWith("http")) return false;
  return undefined;
}

export function parseStudioServers(output: string): StudioServer[] {
  const servers: StudioServer[] = [];
  for (const key of parseRegQueryOutput(output)) {
    const m = /\\Servers\\([^\\]+)$/i.exec(key.path);
    if (!m) continue; // the Servers key itself (DefaultServer...) or a nested subkey
    const host = pick(key.values, "WebServerAddress", "Address");
    if (!host) continue;
    const server: StudioServer = { name: m[1], host };
    const webPort = toPort(pick(key.values, "WebServerPort"));
    if (webPort !== undefined) server.webPort = webPort;
    const superserverPort = toPort(pick(key.values, "Port"));
    if (superserverPort !== undefined) server.superserverPort = superserverPort;
    const prefix = normalizePrefix(pick(key.values, "WebServerURLPrefix", "WebServerInstanceName", "WebServerPrefix"));
    if (prefix) server.pathPrefix = prefix;
    const https = toBool(pick(key.values, "Https", "WebServerHttps", "WebServerProtocol", "Protocol"));
    if (https !== undefined) server.https = https;
    servers.push(server);
  }
  return servers;
}

/** Merges lists from several hives; the same name (case-insensitive) is one server, first wins, gaps filled. */
export function mergeStudioServers(lists: StudioServer[][]): StudioServer[] {
  const byName = new Map<string, StudioServer>();
  for (const list of lists) {
    for (const s of list) {
      const key = s.name.toLowerCase();
      const prev = byName.get(key);
      if (!prev) {
        byName.set(key, { ...s });
        continue;
      }
      for (const [k, v] of Object.entries(s)) {
        const target = prev as unknown as Record<string, unknown>;
        if (target[k] === undefined) target[k] = v;
      }
    }
  }
  return [...byName.values()];
}

export function toConnectionDraft(server: StudioServer): ConnectionDraft {
  return {
    name: server.name,
    host: server.host,
    port: server.webPort ?? DEFAULT_WEB_PORT,
    pathPrefix: server.pathPrefix ?? "",
    https: server.https ?? false,
    portUnknown: server.webPort === undefined,
  };
}

interface ProfileKey {
  host: string;
  port: number;
  pathPrefix?: string;
}

export function markExistingDrafts(drafts: ConnectionDraft[], profiles: ProfileKey[]): MarkedDraft[] {
  const keyOf = (host: string, port: number, prefix?: string) =>
    `${host.trim().toLowerCase()}|${port}|${normalizePrefix(prefix) ?? ""}`;
  const known = new Set(profiles.map((p) => keyOf(p.host, p.port, p.pathPrefix)));
  return drafts.map((d) => ({ ...d, exists: known.has(keyOf(d.host, d.port, d.pathPrefix)) }));
}

/** Parses the raw `{ key, output }` entries returned by the Rust command into deduped servers. */
export function serversFromRegistryOutputs(entries: { key: string; output: string }[]): StudioServer[] {
  return mergeStudioServers(entries.map((e) => parseStudioServers(e.output)));
}
