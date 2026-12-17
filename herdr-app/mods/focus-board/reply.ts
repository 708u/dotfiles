// What the panel types into the board owner's terminal. The prefix tells Claude which question or
// card the person is answering, since the terminal receives it as an ordinary message.

export interface ReplyTarget { thread: string; card: number | null }

// One line, so the terminal submits it as a single message. Null when there is nothing to send.
export function replyText(target: ReplyTarget, body: string): string | null {
  const text = body.replace(/\s*[\r\n]+\s*/g, " ").trim();
  if (!text) return null;
  const card = target.card === null ? "" : ` card=${target.card}`;
  return `[focus-board thread=${target.thread}${card}] ${text}`;
}

export function sendError(stderr: string | null | undefined): string {
  return (stderr ?? "").split("\n").map(line => line.trim()).find(Boolean) ?? "Could not send";
}
