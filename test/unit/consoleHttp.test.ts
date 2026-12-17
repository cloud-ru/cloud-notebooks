import * as http from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import * as zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { ApiError } from "../../src/api/errors";
import { consoleFetch } from "../../src/console/consoleHttp";

const servers: http.Server[] = [];

/** Start an HTTP server on an ephemeral 127.0.0.1 port and resolve with that port. */
function startServer(handler: http.RequestListener): Promise<number> {
  const { promise, resolve } = Promise.withResolvers<number>();
  const server = http.createServer(handler);
  servers.push(server);
  server.listen(0, "127.0.0.1", () => {
    resolve((server.address() as AddressInfo).port);
  });
  return promise;
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => {
      const { promise, resolve } = Promise.withResolvers<void>();
      // Drop any sockets the client left open (keep-alive / hung request) so close() returns promptly.
      server.closeAllConnections();
      server.close(() => resolve());
      return promise;
    }),
  );
});

describe("consoleFetch timeout", () => {
  it(
    "rejects with a network ApiError when the socket never responds",
    async () => {
      // Accept the connection but never write a response: the request must abort on its own timeout.
      const port = await startServer(() => {
        /* intentionally silent — no res.end() */
      });

      const error = await consoleFetch(`http://127.0.0.1:${port}/`, {
        method: "GET",
        headers: {},
        timeoutMs: 100,
      }).then(
        () => undefined,
        (e: unknown) => e,
      );

      expect(error).toBeInstanceOf(ApiError);
      const apiError = error as ApiError;
      expect(apiError.kind).toBe("network");
      // Sub-second timeouts round to 0 s; the message is the Russian user-facing string.
      expect(apiError.message).toBe("Cloud.ru API не отвечает (таймаут 0 с)");
    },
    2000,
  );
});

describe("consoleFetch response", () => {
  it("rejects when the response body is cut off after headers", async () => {
    const port = await startServer((_req, res) => {
      res.writeHead(200, { "content-length": "100" });
      res.write("partial");
      setTimeout(() => res.socket?.destroy(), 10);
    });
    const result = await Promise.race([
      consoleFetch(`http://127.0.0.1:${port}/`, { method: "GET", headers: {}, timeoutMs: 100 })
        .then(() => "resolved", () => "rejected"),
      new Promise<string>((resolve) => setTimeout(() => resolve("pending"), 250)),
    ]);
    expect(result).toBe("rejected");
  });

  it("enforces a total deadline while the server keeps sending small chunks", async () => {
    const port = await startServer((_req, res) => {
      res.writeHead(200);
      const timer = setInterval(() => res.write("x"), 10);
      res.on("close", () => clearInterval(timer));
    });
    const result = await Promise.race([
      consoleFetch(`http://127.0.0.1:${port}/`, { method: "GET", headers: {}, timeoutMs: 80 })
        .then(() => "resolved", () => "rejected"),
      new Promise<string>((resolve) => setTimeout(() => resolve("pending"), 250)),
    ]);
    expect(result).toBe("rejected");
  });

  it("aborts while reading the body", async () => {
    const abort = new AbortController();
    const port = await startServer((_req, res) => {
      res.writeHead(200);
      res.write("partial");
      const timer = setTimeout(() => res.end("late"), 250);
      res.on("close", () => clearTimeout(timer));
    });
    const reading = consoleFetch(`http://127.0.0.1:${port}/`, {
      method: "GET", headers: {}, signal: abort.signal,
    });
    setTimeout(() => abort.abort(), 20);
    await expect(reading).rejects.toThrow();
  });

  it("resolves ok/status/text and does case-insensitive header lookup for a 200 body", async () => {
    const payload = JSON.stringify({ hello: "мир", n: 42 });
    const port = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(payload);
    });

    const res = await consoleFetch(`http://127.0.0.1:${port}/notebooks`, {
      method: "GET",
      headers: { connection: "close" },
    });

    expect(res.ok).toBe(true);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(payload);
    // headers.get lower-cases the lookup name, so a mixed-case query still hits.
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(res.headers.get("x-absent")).toBeNull();
  });

  it("reports ok === false for a non-2xx status", async () => {
    const body = JSON.stringify({ detail: "нет доступа" });
    const port = await startServer((_req, res) => {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(body);
    });

    const res = await consoleFetch(`http://127.0.0.1:${port}/missing`, {
      method: "GET",
      headers: { connection: "close" },
    });

    expect(res.ok).toBe(false);
    expect(res.status).toBe(404);
    expect(await res.text()).toBe(body);
  });

  it("transparently gunzips a gzip-encoded body", async () => {
    const raw = JSON.stringify({ data: [1, 2, 3], note: "сжато" });
    const gzipped = zlib.gzipSync(raw);
    const port = await startServer((_req, res) => {
      res.writeHead(200, { "content-encoding": "gzip", "content-type": "application/json" });
      res.end(gzipped);
    });

    const res = await consoleFetch(`http://127.0.0.1:${port}/`, {
      method: "GET",
      headers: { connection: "close" },
    });

    expect(res.status).toBe(200);
    expect(await res.text()).toBe(raw);
  });

  it("connects even when http.request/get are patched to throw (VS Code proxy override, #173861)", async () => {
    const payload = JSON.stringify({ ok: true });
    const port = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(payload);
    });

    // Simulate VS Code's default `http.proxySupport: "override"`, which replaces http(s).request/get
    // (on the CJS module object) with a proxy-forcing agent. A direct connection must still go
    // through, bypassing the patch. `consoleFetch` and this test share Node's single `node:http`.
    const httpCjs = createRequire(import.meta.url)("node:http") as typeof http;
    const originalRequest = httpCjs.request;
    const originalGet = httpCjs.get;
    httpCjs.request = (() => {
      throw new Error("PATCHED http.request must not be used");
    }) as typeof http.request;
    httpCjs.get = (() => {
      throw new Error("PATCHED http.get must not be used");
    }) as typeof http.get;
    try {
      const res = await consoleFetch(`http://127.0.0.1:${port}/user/v1/workspaces/`, {
        method: "GET",
        headers: { connection: "close" },
      });
      expect(res.status).toBe(200);
      expect(await res.text()).toBe(payload);
    } finally {
      httpCjs.request = originalRequest;
      httpCjs.get = originalGet;
    }
  });

  it("rejects cleartext HTTP for non-loopback hosts and embedded credentials", async () => {
    await expect(
      consoleFetch("http://console.cloud.ru/aicloud/ui/user/v1/workspaces/", { method: "GET", headers: {} }),
    ).rejects.toMatchObject({ kind: "network" });
    await expect(
      consoleFetch("https://user:pass@console.cloud.ru/aicloud/ui/user/v1/workspaces/", { method: "GET", headers: {} }),
    ).rejects.toMatchObject({ kind: "network" });
  });

  it("rejects gzip decompression bombs exceeding MAX_RESPONSE_BYTES", async () => {
    const bomb = zlib.gzipSync(Buffer.alloc(65 * 1024 * 1024));
    const port = await startServer((_req, res) => {
      res.writeHead(200, { "content-encoding": "gzip" });
      res.end(bomb);
    });
    const res = await consoleFetch(`http://127.0.0.1:${port}/`, { method: "GET", headers: { connection: "close" } });
    await expect(res.text()).rejects.toMatchObject({ kind: "network" });
  });
});
