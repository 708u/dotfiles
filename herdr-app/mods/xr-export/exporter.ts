import { ExportWriter, snapshotText } from "./writer.js";
import type { FileIO, Live } from "./writer.js";

export const PUMP_MS = 200;
export const SNAPSHOT_EVERY = 5;

export interface ExportDeps extends FileIO {
  live: Live;
  appHome(): string;
  checking(): boolean;
  every(ms: number, tick: () => void): void;
}

// Writes what the mod sees to the export file. The view calls render() from its own render, and the
// timer registered here does all the writing.
export class Exporter {
  readonly writer: ExportWriter;
  private readonly live: Live;
  private ticks = 0;

  constructor(deps: ExportDeps) {
    this.live = deps.live;
    this.writer = new ExportWriter(deps.appHome() + "/data/xr-export.json", deps);
    // NOTE: render does not run while the window is hidden, so the timer also takes a snapshot
    // every few ticks. offer only records the text and pump writes it, so a tick with no change
    // writes nothing.
    deps.every(PUMP_MS, () => {
      if (++this.ticks % SNAPSHOT_EVERY === 0) this.writer.offer(snapshotText(this.live));
      this.writer.pump();
    });
  }

  // NOTE: Herdr runs render again when the live values read here change. It only records the
  // text, and the timer writes it.
  render() {
    this.writer.offer(snapshotText(this.live));
  }
}

// `herdr-app check` runs init for real, so nothing is started while it loads the mod.
export function startExport(deps: ExportDeps): Exporter | null {
  return deps.checking() ? null : new Exporter(deps);
}
