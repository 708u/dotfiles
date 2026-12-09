// A terminal on another machine is addressed "<machine>/<id>".
export function machineOf(address: string): string | null {
  return address.includes("/") ? address.split("/")[0] : null;
}

export function terminalAddress(machine: string | null, terminal: string): string {
  return machine && !terminal.includes("/") ? machine + "/" + terminal : terminal;
}
