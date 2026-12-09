export const address = (terminal: string, machine: string | null) =>
  machine && !terminal.startsWith(machine + "/") ? machine + "/" + terminal : terminal;

export const machineOf = (address: string) => address.includes("/") ? address.split("/")[0] : null;

// A space's id as its own machine names it, without the machine prefix.
export const localSpaceId = (id: string, machine: string | null) =>
  machine && id.startsWith(machine + "/") ? id.slice(machine.length + 1) : id;
