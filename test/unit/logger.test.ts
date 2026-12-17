import { describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => ({ window: { createOutputChannel: vi.fn() } }));
import { scrubSecrets } from "../../src/util/logger";

describe("Output redaction", () => {
  it("removes URL tokens, headers, and private keys while retaining the request path", () => {
    const input = [
      "GET /api/notebook?token=secret123&trace=ok",
      "GET /lab?cloudru_shim=abc123&x=1",
      "https://console.cloud.ru/cb#id_token=fragTok99&state=ok",
      "https://alice:hunter2@proxy.corp:8080/api",
      "Authorization: Bearer abc.def+1/2=",
      "Basic dXNlcjpzZWNyZXQ=",
      "X-Auth-Token: hdrSecret42",
      "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1MSJ9.sigValue1234",
      '{"password": "my secret pass", "iframe_auth_cookie": "ckVal"}',
      "Cookie: session=abc; other=123",
      "-----BEGIN OPENSSH PRIVATE KEY-----",
      "supersecret",
      "-----END OPENSSH PRIVATE KEY-----",
    ].join("\n");
    const result = scrubSecrets(input);
    expect(result).toContain("/api/notebook?token=<redacted>&trace=ok");
    expect(result).toContain("/lab?cloudru_shim=<redacted>&x=1");
    expect(result).toContain("#id_token=<redacted>&state=ok");
    expect(result).toContain("https://<redacted>@proxy.corp:8080/api");
    expect(result).toContain("<jwt redacted>");
    expect(result).not.toMatch(/secret123|abc\.def|session=abc|supersecret|abc123|fragTok99|hunter2|dXNlcjpzZWNyZXQ|hdrSecret42|sigValue1234|my secret pass|ckVal/);
    expect(result).toContain("<private key redacted>");
  });
});
