import { join, normalize, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { net, protocol } from "electron";

const SCHEME = "app";
const HOST = "timefold";

/**
 * Must run before app 'ready'. "standard" gives app:// URLs normal origin
 * semantics, so the UI's origin is the stable string "app://timefold" that core
 * can allowlist. "secure" treats it like https, which fetch and module scripts
 * require. Loading the UI over file:// instead would send `Origin: null` and
 * trips Chromium's restrictions on ES modules from file URLs.
 */
export function registerUiScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

/** Serves the built UI from `distDir` at app://timefold/, with a strict CSP. */
export function serveUi(distDir: string, apiBaseUrl: string): void {
  const root = normalize(distDir + sep);
  // Scripts and styles only from the app itself; network only to core.
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    `connect-src ${apiBaseUrl}`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");

  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    const file = normalize(join(root, decodeURIComponent(url.pathname)));
    // Refuse anything that resolves outside the UI folder (e.g. /../../secrets).
    if (url.host !== HOST || !file.startsWith(root)) {
      return new Response("not found", { status: 404 });
    }
    const response = await net.fetch(pathToFileURL(file).href);
    const headers = new Headers(response.headers);
    headers.set("Content-Security-Policy", csp);
    return new Response(response.body, { status: response.status, headers });
  });
}
