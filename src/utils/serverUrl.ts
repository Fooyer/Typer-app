export interface ParsedServerUrl {
  host: string;
  port: number;
  https: boolean;
  pathPrefix: string;
}

/** Parses "http(s)://host[:port][/prefix]" into connection fields. Returns null unless the text is a
 * well-formed http/https URL with a host. Default ports (80/443) apply when none is given; the prefix
 * has no trailing slash ("" when absent). Query and hash are ignored. */
export function parseServerUrl(input: string): ParsedServerUrl | null {
  const text = input.trim();
  if (!/^https?:\/\/[^\s/]/i.test(text) || /\s/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const https = url.protocol === "https:";
  if (!https && url.protocol !== "http:") return null;
  if (!url.hostname) return null;
  const port = url.port ? Number(url.port) : https ? 443 : 80;
  const pathPrefix = url.pathname.replace(/\/+$/, "");
  return { host: url.hostname, port, https, pathPrefix };
}
