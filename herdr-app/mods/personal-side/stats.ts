export interface Stat { label: string; pct: number | null; detail: string }

// NOTE: the seven numbers in the order SCRIPT in machine.ts prints them; null for any other output.
export function parse(stdout: string): Stat[] | null {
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
