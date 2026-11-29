import type { ChatMessage } from "@/types";

/**
 * ============================================================================
 * A QUESTION LEFT WITH NO ANSWER SAYS SO (NEXT_PUBLIC_UNANSWERED_TURN_ASK_AGAIN_ENABLED; QA's silent-failure scan,
 * 29 Nov 2026; default off; same flag in both apps)
 * ============================================================================
 *
 * A manager asked "how do I coach <P> who keeps showing up late" and got nothing. The server answered (the agent loop
 * finished in 26 s, the trace reads succeeded), but the answer never reached the thread: its conversation holds her
 * question and no reply, so the browser never appended one, most likely because the page was reloaded or left while it
 * waited. A request does not survive the page, so the thread showed her question and nothing under it, with no error
 * and no way to ask again. She retyped it in a new chat a minute later.
 *
 * On: a thread whose last turn is the manager's question, with nothing in flight on this screen, shows the chat's own
 * failed-turn notice under it (never stored) with Try again, when the question was sent before this page loaded (no
 * request from an earlier page can still answer) or longer ago than any answer can take. Off, as before.
 */

/** Longer than the chat route's own limit (`maxDuration` 120 s): an answer still coming would have come. */
export const NO_ANSWER_AFTER_MS = 130_000;

export const UNANSWERED_TURN_MESSAGE = "The answer to this question did not reach this page (it may have been reloaded or closed while Sunny was answering). Ask again to get it.";

export function unansweredTurnAskAgainEnabled(): boolean {
  const raw = process.env.NEXT_PUBLIC_UNANSWERED_TURN_ASK_AGAIN_ENABLED;
  return typeof raw === "string" && ["1", "true", "yes", "on"].includes(raw.trim().toLowerCase());
}

/**
 * The notice to show under the thread's last question, or null. `pageLoadedAt` is when this page started (the
 * browser's `performance.timeOrigin`); `now` is the clock.
 */
export function unansweredTurnNotice(
  messages: readonly ChatMessage[],
  state: { readonly busy: boolean; readonly now: number; readonly pageLoadedAt: number },
): ChatMessage | null {
  if (!unansweredTurnAskAgainEnabled() || state.busy) return null;
  const last = messages.at(-1);
  if (!last || last.role !== "user" || !last.content.trim()) return null;
  const sentAt = Date.parse(last.createdAt);
  if (!Number.isFinite(sentAt)) return null;
  if (sentAt >= state.pageLoadedAt && state.now - sentAt < NO_ANSWER_AFTER_MS) return null;
  return {
    id: `${last.id}:unanswered`,
    role: "assistant",
    content: "",
    createdAt: last.createdAt,
    error: { kind: "unknown", message: UNANSWERED_TURN_MESSAGE, retryable: true, question: last.content },
  };
}
