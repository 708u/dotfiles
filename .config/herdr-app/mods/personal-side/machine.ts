import { div } from "gpui-kit";
import type { Color, Context, Task } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, exec, spaces, window } from "herdr";
import { icon } from "./menus.js";
import { rateColor } from "./usage.js";
import type { Theme } from "./rows.js";

interface Palette {
  background: Color | null;
  foreground: Color;
  muted: Color;
  dim: Color;
  track: Color;
  fill: (pct: number) => Color;
}

interface Stat { label: string; pct: number | null; detail: string }

const INTERVAL = 30000;
// Another machine's bar is bright, so it reads as not this computer's; its text and meters turn dark
// to stay legible, with red still marking a high load.
const REMOTE: Palette = {
  background: "#f5a742", foreground: "#1c1a17", muted: "#3d3328", dim: "#5e4b33",
  track: "#00000026", fill: (pct: number) => pct < 50 ? "#00000080" : pct < 80 ? "#7a4a00" : "#a3121c",
};

// Prints: CPU idle %, memory free %, disk size KB, disk available KB, memory bytes, cores, 1-minute load.
// Memory uses memory_pressure: top's PhysMem "used" counts the file cache, so it reads near full.
// Disk use is the APFS container's (size - available): df's "Used" counts only the one volume.
const SCRIPT = [
  "idle=$(/usr/bin/top -l 2 -n 0 -s 1 | /usr/bin/awk '/^CPU usage/ { v = $7 } END { print v + 0 }')",
  "free=$(/usr/bin/memory_pressure | /usr/bin/awk -F': ' '/free percentage/ { print $2 + 0 }')",
  "disk=$(/bin/df -k /System/Volumes/Data | /usr/bin/awk 'NR == 2 { print $2, $4 }')",
  "echo $idle $free $disk $(/usr/sbin/sysctl -n hw.memsize hw.ncpu) $(/usr/sbin/sysctl -n vm.loadavg | /usr/bin/awk '{ print $2 }')",
].join("\n");

function parse(stdout: string): Stat[] | null {
  const v = stdout.trim().split(/\s+/).map(Number);
  if (v.length !== 7 || v.some(Number.isNaN)) return null;
  const [idle, free, size, avail, memsize, cores, load] = v;
  const used = size - avail;
  const gb = (n: number, unit: number) => (n / unit).toFixed(0);
  return [
    { label: "CPU", pct: Math.round(100 - idle), detail: `load ${load.toFixed(1)} / ${cores} cores` },
    { label: "Mem", pct: Math.round(100 - free), detail: `memory pressure · ${gb(memsize, 2 ** 30)} GB` },
    // Decimal GB, as Finder reports disks.
    { label: "Disk", pct: Math.round(used / size * 100), detail: `${gb(used * 1024, 1e9)} / ${gb(size * 1024, 1e9)} GB` },
  ];
}

const EMPTY = ["CPU", "Mem", "Disk"].map((label): Stat => ({ label, pct: null, detail: "" }));

// The machine the shown space's terminals run on: an `hc machine ls` name, null for this one.
const activeMachine = () => spaces().find(s => s.active)?.machine ?? null;

export class MachineStats {
  declare machine: string | null;
  declare cache: Map<string | null, Stat[]>;
  declare failed: boolean;
  declare timer: Task | null;
  declare seq: number;

  constructor(cx: Context) {
    this.machine = activeMachine();
    // Last values per machine, so switching spaces shows them while the new ones load.
    this.cache = new Map();
    this.failed = false;
    this.start(cx);
  }

  get stats() {
    return this.cache.get(this.machine) ?? EMPTY;
  }

  // Polling stops while the window is hidden; render starts it again.
  start(cx: Context) {
    this.timer?.cancel();
    this.timer = null;
    if (checking()) return;
    this.load(cx);
    this.timer = cx.timer.every(INTERVAL, (cx) => {
      if (window()?.visible === false) {
        this.timer?.cancel();
        this.timer = null;
        return;
      }
      this.load(cx);
    });
  }

  // Restarts the polling when the shown space is on another machine.
  follow(cx: Context) {
    const machine = activeMachine();
    if (machine === this.machine) return;
    this.machine = machine;
    this.failed = false;
    this.start(cx);
  }

  load(cx: Context) {
    const machine = this.machine;
    const seq = this.seq = (this.seq ?? 0) + 1;
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", SCRIPT], { on: machine, timeout: 20000 }).catch((): null => null);
      const stats = r?.code === 0 ? parse(r.stdout) : null;
      if (stats) this.cache.set(machine, stats);
      // A reply from a machine no longer shown only updates its cache.
      if (seq === this.seq) this.failed = !stats;
      cx.notify();
    });
  }

  running() {
    return Boolean(this.timer);
  }

  palette(t: Theme): Palette {
    if (this.machine) return REMOTE;
    return {
      background: null, foreground: t.foreground, muted: t.muted, dim: t.dim,
      track: t.hover, fill: (pct: number) => pct < 50 ? t.muted : rateColor(pct),
    };
  }

  stat(p: Palette, stat: Stat) {
    const { label, pct, detail } = stat;
    const fill = pct === null ? null : p.fill(pct);
    return h_flex().gap(7).items_center().whitespace_nowrap()
      .child(div().text_color(p.muted).child(label))
      .child(div().w(48).h(4).rounded(2).bg(p.track)
        .when(pct !== null, el => el.child(div().h_full().rounded(2).bg(fill).w(`${Math.min(pct, 100)}%`))))
      .child(div().w(32).text_right().font_medium().text_color(pct === null ? p.dim : pct < 50 ? p.foreground : fill)
        .child(pct === null ? "-" : `${pct}%`))
      .when(Boolean(detail), el => el.child(div().text_color(p.dim).child(detail)));
  }

  render(t: Theme, cx: Context) {
    this.follow(cx);
    const p = this.palette(t);
    return h_flex().id("machine-stats").size_full().px(14).gap(22).items_center().overflow_hidden().text_size(11.5)
      .when(Boolean(p.background), el => el.bg(p.background))
      .when(this.failed, el => el.opacity(0.6).tooltip("Could not reach it: showing the last values"))
      .child(h_flex().gap(6).items_center().text_color(this.machine ? p.foreground : p.muted)
        .child(icon(this.machine ? "server" : "monitor", 13)).child(this.machine ?? "This computer"))
      .children(this.stats.map(stat => this.stat(p, stat)));
  }
}
