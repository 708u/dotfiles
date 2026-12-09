import type { PaneInfo, TabInfo } from "herdr";

// NOTE: label() and clean() follow the personal-tabs tab bar, so a tab reads the same in both.
// A tab nobody named is called by its position, which says nothing about the work. Where its agent's
// title says nothing either, its terminal's name (hc run --name) is the only thing telling tabs apart here.
const clean = (s: string) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
export function label(tab: TabInfo, lead: PaneInfo, terminalName: string) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : terminalName ?? prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}
