// Display titles for editor tabs: when the same document is open on more than one distinct
// connection + namespace, each of those tabs gets a disambiguating suffix ("User.Foo.cls — DEV").
// Pure logic; the lookups (workspace root labels, connection names) are injected.

export interface TabTitleInput {
  id: string;
  title: string;
  docName?: string;
  connectionId?: string;
  namespace?: string;
}

export interface TabTitleLookups {
  /** Label of the active workspace's root with this connection + namespace, if any. */
  rootLabel(connectionId: string, namespace: string): string | undefined;
  /** Human name of a connection (profile name or host:port), if known. */
  connectionName(connectionId: string): string | undefined;
}

export interface TabDisplay {
  title: string;
  /** "connection · NAMESPACE" — only for tabs that belong to a server. */
  tooltip?: string;
}

const SEP = "\u0000";

export function computeTabTitles(tabs: TabTitleInput[], lookups: TabTitleLookups): Map<string, TabDisplay> {
  const connName = (id: string) => lookups.connectionName(id) || id;
  const result = new Map<string, TabDisplay>();

  // docName -> distinct (connection, namespace) pairs it is open on
  const groups = new Map<string, Map<string, { connectionId: string; namespace: string }>>();
  for (const tab of tabs) {
    if (!tab.docName || !tab.connectionId) continue;
    const namespace = tab.namespace ?? "";
    let group = groups.get(tab.docName);
    if (!group) groups.set(tab.docName, (group = new Map()));
    group.set(tab.connectionId + SEP + namespace, { connectionId: tab.connectionId, namespace });
  }

  for (const tab of tabs) {
    if (!tab.connectionId) {
      result.set(tab.id, { title: tab.title });
      continue;
    }
    const namespace = tab.namespace ?? "";
    const full = `${connName(tab.connectionId)} · ${namespace}`;
    const pairs = tab.docName ? [...(groups.get(tab.docName)?.values() ?? [])] : [];
    if (pairs.length < 2) {
      result.set(tab.id, { title: tab.title, tooltip: full });
      continue;
    }
    const label = lookups.rootLabel(tab.connectionId, namespace);
    let suffix: string;
    if (label) suffix = label;
    else if (new Set(pairs.map((p) => p.namespace)).size === pairs.length) suffix = namespace;
    else if (new Set(pairs.map((p) => p.connectionId)).size === pairs.length) suffix = connName(tab.connectionId);
    else suffix = full;
    result.set(tab.id, { title: `${tab.title} — ${suffix}`, tooltip: full });
  }
  return result;
}
