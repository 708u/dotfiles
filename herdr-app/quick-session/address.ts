// A terminal on another machine is addressed "<machine>/<id>".
export function terminalAddress(machine: string | null, terminal: string): string {
  return machine && !terminal.includes("/") ? machine + "/" + terminal : terminal;
}
