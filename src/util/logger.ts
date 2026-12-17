import * as vscode from "vscode";

/** Single OutputChannel for the extension. Scrubs obvious secrets before writing. */
export class Logger {
  private readonly channel: vscode.OutputChannel;

  constructor(name = "Cloud.ru Distributed Train") {
    this.channel = vscode.window.createOutputChannel(name);
  }

  info(message: string): void {
    this.write("INFO", message);
  }

  warn(message: string): void {
    this.write("WARN", message);
  }

  error(message: string, err?: unknown): void {
    const detail = err instanceof Error ? `${err.message}` : err ? String(err) : "";
    this.write("ERROR", detail ? `${message} :: ${detail}` : message);
  }

  show(): void {
    this.channel.show(true);
  }

  private write(level: string, message: string): void {
    const safe = scrubSecrets(message).replace(/[\r\n]+/g, " ");
    this.channel.appendLine(`${new Date().toISOString()} [${level}] ${safe}`);
  }

  dispose(): void {
    this.channel.dispose();
  }
}

/** Best-effort redaction so tokens/keys never land in the log. */
export function scrubSecrets(text: string): string {
  return text
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi, "<private key redacted>")
    .replace(/([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+:[^/\s@]+)@/gi, "$1<redacted>@")
    .replace(/((?:Bearer|Basic)\s+)[A-Za-z0-9._~+/=-]+/gi, "$1<redacted>")
    .replace(/\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g, "<jwt redacted>")
    .replace(/([?&#](?:access_token|refresh_token|id_token|token|cloudru_shim|iframe_auth_cookie|client_secret|code|session|session_token|password|api_key|private_key|x-api-key)=)[^&#\s]+/gi, "$1<redacted>")
    .replace(/(\b(?:Authorization|Cookie|Set-Cookie|X-Auth-Token|X-Access-Token|X-Api-Key)\s*[:=]\s*)[^\r\n]+/gi, "$1<redacted>")
    .replace(/((["']?)(?:client_secret|x-api-key|api_key|access_token|refresh_token|id_token|iframe_auth_cookie|session_token|private_key|password)\2\s*[:=]\s*)(["'])(?:\\.|(?!\3)[^\\\r\n])*\3/gi, "$1$3<redacted>$3")
    .replace(/(\b(?:client_secret|x-api-key|api_key|access_token|refresh_token|id_token|iframe_auth_cookie|session_token|private_key|password)\s*[:=]\s*)[^"',}&#\s]+/gi, "$1<redacted>");
}
