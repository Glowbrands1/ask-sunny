/**
 * TERMINATION_INTAKE_ENABLED (port of Ask Bubbles: QA's 17k live test, 12 Nov 2026). A termination letter's own sentence:
 * "your employment … is / has been / will be / was (hereby) terminated / ended" ("Dear <C>, Your employment with … is
 * terminated effective 11/10/26."). Never a question about terminating ("is your employment terminated if …?",
 * "should <C> be terminated?"). Read by the chat route's form reader (`template-intent.ts`) and by the loop's exit card
 * gate (`ai/agent-loop/tools.ts`), so both paths read a letter alike.
 */
export const TERMINATION_LETTER = /\byour\s+employment\b[^.?!\n]{0,80}?\b(?:is|has\s+been|will\s+be|was)\s+(?:hereby\s+)?(?:terminated|ended)\b/i;

/** The words hold a termination letter's own sentence and are not a question. */
export function isTerminationLetter(text: string): boolean {
  return !text.trim().endsWith("?") && TERMINATION_LETTER.test(text);
}
