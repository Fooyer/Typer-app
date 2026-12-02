import { describe, expect, it } from "vitest";
import {
  DEFAULT_WEB_PORT,
  mergeStudioServers,
  parseRegQueryOutput,
  parseStudioServers,
  toConnectionDraft,
  markExistingDrafts,
  type StudioServer,
} from "./studioServers";

const HKLM = [
  "",
  "HKEY_LOCAL_MACHINE\\SOFTWARE\\Intersystems\\Cache\\Servers",
  "    DefaultServer    REG_SZ    LOCAL",
  "",
  "HKEY_LOCAL_MACHINE\\SOFTWARE\\Intersystems\\Cache\\Servers\\LOCAL",
  "    Address    REG_SZ    127.0.0.1",
  "    Port    REG_DWORD    0x7a8",
  "    Connection Security Level    REG_SZ    0",
  "",
  "HKEY_LOCAL_MACHINE\\SOFTWARE\\Intersystems\\Cache\\Servers\\PROD IRIS",
  "    Address    REG_SZ    srv-prod.example.com",
  "    Port    REG_DWORD    0x7a8",
  "    WebServerAddress    REG_SZ    web.example.com",
  "    WebServerPort    REG_DWORD    0x1bb",
  "    WebServerURLPrefix    REG_SZ    iris",
  "    Https    REG_DWORD    0x1",
  "",
].join("\r\n");

describe("parseRegQueryOutput", () => {
  it("reads keys and values with spaces, CRLF and blank lines", () => {
    const keys = parseRegQueryOutput(HKLM);
    expect(keys).toHaveLength(3);
    expect(keys[2].path).toMatch(/PROD IRIS$/);
    expect(keys[1].values["Connection Security Level"]).toBe("0");
  });

  it("converts REG_DWORD hex to decimal strings", () => {
    const keys = parseRegQueryOutput(HKLM);
    expect(keys[1].values.Port).toBe("1960");
    expect(keys[2].values.WebServerPort).toBe("443");
  });

  it("handles empty values", () => {
    const keys = parseRegQueryOutput("HKEY_LOCAL_MACHINE\\X\\Servers\\A\r\n    Foo    REG_SZ    \r\n    Bar    REG_SZ\r\n");
    expect(keys[0].values.Foo).toBe("");
    expect(keys[0].values.Bar).toBe("");
  });
});

describe("parseStudioServers", () => {
  it("returns one server per subkey and skips the Servers key itself", () => {
    const servers = parseStudioServers(HKLM);
    expect(servers.map((s) => s.name)).toEqual(["LOCAL", "PROD IRIS"]);
    expect(servers[0]).toMatchObject({ host: "127.0.0.1", superserverPort: 1960 });
    expect(servers[0].webPort).toBeUndefined();
  });

  it("prefers the web server address and reads port, prefix and https", () => {
    const s = parseStudioServers(HKLM)[1];
    expect(s).toMatchObject({ host: "web.example.com", webPort: 443, pathPrefix: "/iris", https: true, superserverPort: 1960 });
  });

  it("falls back to the instance name for the prefix and reads a protocol string", () => {
    const out = [
      "HKEY_CURRENT_USER\\SOFTWARE\\Intersystems\\Cache\\Servers\\DEV",
      "    Address    REG_SZ    dev",
      "    WebServerInstanceName    REG_SZ    /dev1/",
      "    WebServerProtocol    REG_SZ    https",
    ].join("\n");
    expect(parseStudioServers(out)[0]).toMatchObject({ host: "dev", pathPrefix: "/dev1", https: true });
  });

  it("ignores nested subkeys and servers without an address", () => {
    const out = [
      "HKEY_LOCAL_MACHINE\\S\\Intersystems\\Cache\\Servers\\A",
      "    Address    REG_SZ    a",
      "HKEY_LOCAL_MACHINE\\S\\Intersystems\\Cache\\Servers\\A\\Sub",
      "    Address    REG_SZ    other",
      "HKEY_LOCAL_MACHINE\\S\\Intersystems\\Cache\\Servers\\EMPTY",
      "    Port    REG_DWORD    0x7a8",
    ].join("\n");
    const servers = parseStudioServers(out);
    expect(servers.map((s) => s.name)).toEqual(["A"]);
    expect(servers[0].host).toBe("a");
  });
});

describe("mergeStudioServers", () => {
  it("dedupes the same name (case-insensitive) across hives, filling gaps", () => {
    const a: StudioServer = { name: "LOCAL", host: "127.0.0.1", superserverPort: 1972 };
    const b: StudioServer = { name: "local", host: "other", webPort: 8080 };
    const merged = mergeStudioServers([[a], [b]]);
    expect(merged).toEqual([{ name: "LOCAL", host: "127.0.0.1", superserverPort: 1972, webPort: 8080 }]);
  });
});

describe("toConnectionDraft", () => {
  it("uses the web port when known", () => {
    expect(toConnectionDraft({ name: "A", host: "h", webPort: 8080, pathPrefix: "/x", https: true })).toEqual({
      name: "A",
      host: "h",
      port: 8080,
      pathPrefix: "/x",
      https: true,
      portUnknown: false,
    });
  });

  it("falls back to 52773 flagged unknown when there is no web port", () => {
    const d = toConnectionDraft({ name: "A", host: "h", superserverPort: 1972 });
    expect(d).toMatchObject({ port: DEFAULT_WEB_PORT, portUnknown: true, pathPrefix: "", https: false });
  });
});

describe("markExistingDrafts", () => {
  const draft = toConnectionDraft({ name: "A", host: "Srv.Local", webPort: 52773, pathPrefix: "/p" });
  it("flags drafts matching host (case-insensitive), port and prefix", () => {
    const profiles = [{ host: "srv.local", port: 52773, pathPrefix: "/p/" }];
    expect(markExistingDrafts([draft], profiles)[0].exists).toBe(true);
  });
  it("does not flag when port or prefix differ", () => {
    expect(markExistingDrafts([draft], [{ host: "srv.local", port: 80, pathPrefix: "/p" }])[0].exists).toBe(false);
    expect(markExistingDrafts([draft], [{ host: "srv.local", port: 52773 }])[0].exists).toBe(false);
  });
});
