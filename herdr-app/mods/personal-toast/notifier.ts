import type { notify } from "herdr";

type Notification = Parameters<typeof notify>[0];

export const quote = (s: unknown) => `'${String(s).replace(/'/g, "'\\''")}'`;

// herdrApp is read only when the notification has an action.
export function notifierArgs(p: Notification, bundleId: string, herdrApp: string): string[] {
  const title = p.body ? p.title ?? "Herdr" : "Herdr";
  // terminal-notifier reads a message starting with "[" as something else unless escaped.
  const message = String(p.body || p.title || "").replace(/^\[/, "\\[");
  const args = ["-title", title, "-message", message, "-activate", bundleId];
  if (p.action?.name) {
    const json = p.action.args && Object.keys(p.action.args).length ? ` ${quote(JSON.stringify(p.action.args))}` : "";
    args.push("-execute", `${quote(herdrApp)} do ${quote(p.action.name)}${json} >/dev/null 2>&1`);
  }
  return args;
}
