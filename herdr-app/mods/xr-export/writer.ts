// The JSON the herdr-xr host reads from $HERDR_APP_HOME/data/xr-export.json, and the writer that
// keeps that file up to date.

export const VERSION = 1;
export const STALL_MS = 10_000;
export const FILE_LIMIT = 1024 * 1024;

export const KEYS = [
  "home", "theme", "panes", "spaces", "terminals", "agents", "focused",
  "settings", "keys", "layout", "layoutOptions", "machines", "updates", "window",
] as const;

export type Key = (typeof KEYS)[number];
export type Live = Record<Key, () => unknown>;

// NOTE: writeTextFile refuses text over Herdr's file limit. When the snapshot is too large, the
// largest values are left out one at a time and listed in dropped, so the file does not go stale
// without a sign.
export function snapshotText(live: Live, limit = FILE_LIMIT): string {
  const snapshot: Record<string, unknown> = { version: VERSION };
  for (const key of KEYS) snapshot[key] = live[key]();
  let text = JSON.stringify(snapshot) + "\n";
  if (utf8Length(text) <= limit) return text;
  const largest = KEYS
    .map((key): [Key, number] => [key, utf8Length(JSON.stringify(snapshot[key]) ?? "")])
    .sort((a, b) => b[1] - a[1]);
  const dropped: Key[] = [];
  for (const [key] of largest) {
    delete snapshot[key];
    dropped.push(key);
    snapshot.dropped = dropped;
    text = JSON.stringify(snapshot) + "\n";
    if (utf8Length(text) <= limit) break;
  }
  return text;
}

// NOTE: The limit is in UTF-8 bytes, and Herdr's mod runtime has no TextEncoder.
export function utf8Length(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

export interface FileIO {
  readTextFile(path: string): Promise<string | null>;
  writeTextFile(path: string, text: string, expected: string | null): Promise<null>;
  log(message: string): void;
}

type Busy = { what: "read" | "write"; since: number; token: number };
type Rejected = { text: string; expected: string | null; error: unknown };

// NOTE: writeTextFile writes only while the file still holds the expected text, so the writer keeps
// what it last wrote, and when a write is rejected because the file changed it reads the file again
// and retries.
// NOTE: Herdr cancels a host call such as writeTextFile or cx.sleep together with the view that was
// running when the call was made, and a promise continuation can run while another mod's view is
// running. So every file call starts from pump, which only this view's own timer calls, and never
// from a continuation of render.
export class ExportWriter {
  queued: string | null = null;
  // undefined: the file has not been read yet, or must be read again.
  onDisk: string | null | undefined = undefined;
  private failed: string | null = null;
  private rejected: Rejected | null = null;
  private busy: Busy | null = null;
  private token = 0;
  readonly path: string;
  private readonly io: FileIO;
  private readonly now: () => number;

  constructor(path: string, io: FileIO, now: () => number = () => Date.now()) {
    this.path = path;
    this.io = io;
    this.now = now;
  }

  offer(text: string) {
    this.queued = text;
  }

  pump() {
    if (this.busy) {
      if (this.now() - this.busy.since < STALL_MS) return;
      // A call that never settles would hold up every later write, so it is abandoned and the
      // file is read again.
      this.io.log(`xr-export: ${this.busy.what} of ${this.path} did not finish in ${STALL_MS} ms; starting over`);
      this.busy = null;
      this.onDisk = undefined;
    }
    if (this.onDisk === undefined) {
      this.start("read", () => this.io.readTextFile(this.path), (text) => this.afterRead(text as string | null), (e) => {
        this.io.log(`xr-export: cannot read ${this.path}: ${e}`);
        this.afterRead(null);
      });
      return;
    }
    const text = this.queued;
    if (text === null || text === this.onDisk || text === this.failed) return;
    const expected = this.onDisk;
    this.start("write", () => this.io.writeTextFile(this.path, text, expected), () => {
      this.onDisk = text;
      this.failed = null;
    }, (e) => {
      this.rejected = { text, expected, error: e };
      this.onDisk = undefined;
    });
  }

  private afterRead(text: string | null) {
    const rejected = this.rejected;
    this.rejected = null;
    // The file still holds what the rejected write expected, so the write failed for another
    // reason, such as the size limit, and the same text is not tried again.
    if (rejected && text === rejected.expected) {
      this.failed = rejected.text;
      this.io.log(`xr-export: cannot write ${this.path}: ${rejected.error}`);
    }
    this.onDisk = text;
  }

  private start(what: Busy["what"], call: () => Promise<unknown>, ok: (value: unknown) => void, fail: (error: unknown) => void) {
    const token = ++this.token;
    this.busy = { what, since: this.now(), token };
    const settle = (f: (value: unknown) => void) => (value: unknown) => {
      if (this.busy?.token !== token) return;
      this.busy = null;
      f(value);
    };
    let promise: Promise<unknown>;
    try {
      promise = Promise.resolve(call());
    } catch (e) {
      promise = Promise.reject(e);
    }
    promise.then(settle(ok), settle(fail));
  }
}
