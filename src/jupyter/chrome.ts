import * as fs from "node:fs";
import * as path from "node:path";

// Common install locations for a Chromium-family browser we can drive over CDP, per platform.
function candidatesForPlatform(platform: NodeJS.Platform): string[] {
  switch (platform) {
    case "darwin":
      return [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      ];
    case "linux":
      return [
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/microsoft-edge",
        "/usr/bin/brave-browser",
      ];
    case "win32": {
      const pf = process.env["PROGRAMFILES"] || "C:\\Program Files";
      const pf86 = process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)";
      const localAppData = process.env["LOCALAPPDATA"];
      return [
        `${pf}\\Google\\Chrome\\Application\\chrome.exe`,
        `${pf86}\\Google\\Chrome\\Application\\chrome.exe`,
        // Only include the per-user AppData path when LOCALAPPDATA is actually set; otherwise it
        // would resolve to the drive root `\Google\Chrome\...`, which is user-creatable on Windows.
        ...(localAppData ? [`${localAppData}\\Google\\Chrome\\Application\\chrome.exe`] : []),
        `${pf86}\\Microsoft\\Edge\\Application\\msedge.exe`,
      ];
    }
    default:
      return [];
  }
}

function isExecutableFile(candidate: string): boolean {
  try {
    if (!fs.statSync(candidate).isFile()) return false;
    if (process.platform !== "win32") fs.accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Resolve a browser executable: an explicit absolute override wins, otherwise probe known locations. */
export function findChrome(override?: string): string | undefined {
  const trimmed = override?.trim();
  if (trimmed) {
    return path.isAbsolute(trimmed) && isExecutableFile(trimmed) ? trimmed : undefined;
  }
  for (const candidate of candidatesForPlatform(process.platform)) {
    if (candidate && isExecutableFile(candidate)) return candidate;
  }
  return undefined;
}
