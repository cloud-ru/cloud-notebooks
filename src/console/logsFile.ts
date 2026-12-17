// Pure helpers for the notebook logs download endpoint (GET /notebooks/v2/{ns}/{name}/logs/download).
// No `vscode`/network imports → unit-testable.

const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/g;
const WINDOWS_RESERVED_RE = /[<>:"|?*]/g;

/** Strip path separators, traversal segments, and control chars into a safe single filename. */
export function sanitizeDownloadFileName(raw: string | null | undefined, fallback = "notebook-logs.txt"): string {
  if (!raw) return fallback;
  // Take the last path segment across both POSIX and Windows separators.
  const base = raw
    .replace(CONTROL_CHARS_RE, "")
    .split(/[\\/]/)
    .pop()
    ?.replace(WINDOWS_RESERVED_RE, "_")
    .trim();
  if (!base || base === "." || base === ".." || base.startsWith(".")) return fallback;
  return base;
}

/**
 * Parse the archive file name from a `Content-Disposition` header, falling back to
 * `<notebookName>.txt` (mirrors the web app). Handles both RFC 5987 (`filename*=UTF-8''…`) and the
 * plain quoted form, sanitizing away any directory traversal or control characters.
 */
export function parseDownloadFileName(header: string | null | undefined, notebookName: string): string {
  const safeBase = sanitizeDownloadFileName(notebookName, "notebook-logs");
  const fallback = `${safeBase}.txt`;
  if (!header) return fallback;
  const utf8 = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8) {
    try {
      return sanitizeDownloadFileName(decodeURIComponent(utf8[1]), fallback);
    } catch {
      return fallback;
    }
  }
  const plain = header.match(/filename="?([^";]+)"?/i);
  return sanitizeDownloadFileName(plain?.[1], fallback);
}

/** ISO string of the instant `daysAgo` days before now ("start_date" param). */
export function isoDaysAgo(daysAgo: number, now: number = Date.now()): string {
  return new Date(now - daysAgo * 24 * 60 * 60 * 1000).toISOString();
}
