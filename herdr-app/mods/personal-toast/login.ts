// NOTE: matches the notification hc posts when a machine needs a login.
export function loginMachine(body: string): string | null {
  const m = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(body ?? "");
  return m ? m[1] : null;
}
