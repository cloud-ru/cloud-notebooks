// Pure helpers for editing an OpenSSH `config` file. No `vscode` → unit-testable.

export interface SshHostEntry {
  host: string;
  port: number;
  username: string;
  identityFile: string;
}

const SSH_ALIAS_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const SSH_HOST_RE = /^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/;
const SSH_USER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const UNSAFE_SSH_PATH_RE = /[\r\n\0"]/;

function assertMatch(value: string, pattern: RegExp, label: string): string {
  if (!pattern.test(value)) {
    throw new Error(`Invalid SSH ${label}: disallowed characters`);
  }
  return value;
}

function assertPort(port: number): number {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid SSH port: ${String(port)}`);
  }
  return port;
}

function formatQuotedSshPath(value: string, label: string): string {
  if (!value || UNSAFE_SSH_PATH_RE.test(value)) {
    throw new Error(`Invalid SSH ${label}: disallowed characters`);
  }
  // Escape literal `%` so OpenSSH does not expand %-tokens (%h, %r, …) inside quoted paths.
  return value.replaceAll("%", "%%");
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Replace or append a clearly-marked managed `Host` stanza for `alias` in an ssh config file. */
export function upsertSshConfigBlock(existing: string, alias: string, stanza: string): string {
  assertMatch(alias, SSH_ALIAS_RE, "alias");
  const begin = `# >>> cloud.ru:${alias} >>>`;
  const end = `# <<< cloud.ru:${alias} <<<`;
  const block = `${begin}\n${stanza}\n${end}`;
  const re = new RegExp(`${escapeRegex(begin)}[\\s\\S]*?${escapeRegex(end)}`);
  if (re.test(existing)) return existing.replace(re, () => block);
  const prefix = existing.trim() ? `${existing.replace(/\s*$/, "")}\n\n` : "";
  return `${prefix}${block}\n`;
}

/** Build the SSH `Host` stanza. Paths are quoted to tolerate spaces; RSA fallback is enabled. */
export function formatHostStanza(alias: string, entry: SshHostEntry, knownHostsFile: string): string {
  const safeAlias = assertMatch(alias, SSH_ALIAS_RE, "alias");
  const safeHost = assertMatch(entry.host, SSH_HOST_RE, "host");
  const safeUser = assertMatch(entry.username, SSH_USER_RE, "username");
  const safePort = assertPort(entry.port);
  const safeIdentity = formatQuotedSshPath(entry.identityFile, "identityFile");
  const safeKnownHosts = formatQuotedSshPath(knownHostsFile, "knownHostsFile");
  return [
    `Host ${safeAlias}`,
    `  HostName ${safeHost}`,
    `  User ${safeUser}`,
    `  Port ${safePort}`,
    `  IdentityFile "${safeIdentity}"`,
    `  IdentitiesOnly yes`,
    `  HostKeyAlgorithms +ssh-rsa`,
    `  PubkeyAcceptedAlgorithms +ssh-rsa`,
    `  StrictHostKeyChecking yes`,
    `  UserKnownHostsFile "${safeKnownHosts}"`,
  ].join("\n");
}
