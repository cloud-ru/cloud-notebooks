import * as http from "node:http";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/**
 * Quick liveness probe for a local shim reached over the SSH tunnel. Used to detect a dead tunnel
 * (e.g. after a pause→resume recreated the pod) before reusing a cached shim, so the kernel picker /
 * webview reconnect instead of hanging forever on a stale proxy.
 *
 * Uses `new http.ClientRequest` directly (bypassing VS Code's `http.proxySupport` monkey-patch on
 * `http.get`) so `Authorization: token <shim-secret>` can never be forwarded to a system proxy.
 *
 * Only 2xx/3xx count as alive: every caller probes a `NotebookShim`, whose 502 means the SSH channel
 * to the pod is gone. `headers` carries the shim credential (`NotebookShim.authHeaders`) — without it
 * the shim answers 403 and the probe reports dead.
 */
export function probeHttpAlive(
  url: string,
  opts: { timeoutMs?: number; headers?: Record<string, string> } = {},
): Promise<boolean> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return Promise.resolve(false);
  }
  if (target.protocol !== "http:" || !LOOPBACK_HOSTS.has(target.hostname.toLowerCase())) {
    return Promise.resolve(false);
  }
  const timeoutMs = opts.timeoutMs ?? 3000;
  const { promise, resolve } = Promise.withResolvers<boolean>();
  let settled = false;
  let timer: NodeJS.Timeout | undefined;
  const done = (alive: boolean): void => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    resolve(alive);
  };
  const req = new http.ClientRequest(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || undefined,
      path: target.pathname + target.search,
      method: "GET",
      headers: opts.headers,
      agent: false,
    },
    (res) => {
      const status = res.statusCode ?? 0;
      req.destroy(); // stop immediately after reading status — never drain streaming/SSE endpoints
      done(status >= 200 && status < 400);
    },
  );
  timer = setTimeout(() => {
    req.destroy();
    done(false);
  }, timeoutMs);
  req.on("error", () => done(false));
  req.end();
  return promise;
}
