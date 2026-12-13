// What this sidebar adds to the shipped rows: a Claude Code agent's model, effort, context and
// subagents from its terminal's labels, and a space's priority.

import { div } from "gpui-kit";
import type { Color } from "gpui-kit";
import { h_flex } from "gpui-base";
import { hc, panes, terminals } from "herdr";
import type { AgentInfo, Program, SpaceInfo, TerminalSelectionState } from "herdr";
import { claudeTokens, spaceTerminals } from "./labels.js";
import type { Priority } from "./labels.js";

export type Theme = Record<string, Color>;

export interface CoreTerminal extends TerminalSelectionState {
  address: string;
  labels?: Record<string, string>;
  state?: string;
  parent?: string;
  status?: string;
  name?: string;
  template?: string;
  program?: Program;
}

export const isClaude = (a: Pick<AgentInfo, "program" | "app">) => a?.program?.key === "claude" || a?.app === "claude-code";
export const isCodex = (a: Pick<AgentInfo, "program" | "app">) => a?.program?.key === "codex" || a?.app === "codex";

// Labels every terminal of the space, so the priority holds whichever of them the space is read from;
// null clears it.
export async function setSpacePriority(s: SpaceInfo, value: Priority | null) {
  const addresses = spaceTerminals(s, panes(), terminals() as CoreTerminal[]);
  await Promise.all(addresses.map(address => hc(["label", address, `space.priority=${value ?? ""}`])));
}

// "model · effort · ctx N% · subagents N · branch", missing ones dropped with their separator;
// null when there is none. Only the branch gives way when the row is narrow.
export function claudeDetail(t: Theme, labels: Record<string, string>) {
  const tokens = claudeTokens(t, labels);
  if (!tokens.length) return null;
  return h_flex().min_w(0).items_center().overflow_hidden().children(tokens.flatMap((token, i) => [
    ...(i > 0 ? [div().flex_none().text_color(t.dim).child("\u{a0}·\u{a0}")] : []),
    div().when(token.fixed, el => el.flex_none()).when(!token.fixed, el => el.min_w(0).truncate())
      .text_color(token.color).child(token.text),
  ]));
}
