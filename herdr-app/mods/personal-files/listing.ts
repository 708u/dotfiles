export interface Entry {
  name: string;
  dir: boolean;
}

export const PER_FOLDER = 500, TOTAL = 5000;

export const under = (root: string, path: string) => `${root.endsWith("/") ? root : root + "/"}${path}`;

// The listing script prints a kind ("d" or "f") and a name per entry, each ended by a NUL.
export function parseListing(stdout: string): Entry[] {
  const fields = stdout.split("\0"), out: Entry[] = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

// ConvertTo-Json writes a lone object for a single entry and nothing for an empty folder.
export function parseWindowsListing(stdout: string): Entry[] {
  const result = JSON.parse(stdout || "[]") as Entry | Entry[];
  return Array.isArray(result) ? result : [result];
}

// PowerShell reads curly single quotes as quotes too, so they're doubled like '.
export const powershellQuote = (path: string) => "'" + path.replace(/['‘’‚‛]/g, "$&$&") + "'";

// Keeps what fits beside the `used` entries of other folders, folders first, then by name.
export function fitEntries(entries: Entry[], used: number): { kept: Entry[]; limited: boolean } {
  return {
    kept: entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)),
    limited: entries.length > PER_FOLDER || used + entries.length > TOTAL,
  };
}

// Ids from another machine start with "<machine>/"; outside a pane only the terminal id tells the machine.
export function machineOf(focus: { pane: string | null; terminal: string | null } | null, space: { machine: string | null } | undefined): string | null {
  return focus?.pane === null ? (focus.terminal?.includes("/") ? focus.terminal.split("/")[0] : null) : space?.machine ?? null;
}
