import { modelRetryEnabled } from "@/lib/config/chat-quality-flags";

import { isOverloadedError } from "./ai-error-facts";
import { AiError } from "./errors";

/**
 * Timeouts and a plain overloaded message.
 *
 * Off, the caller omits request options, so the SDK's own timeout and
 * retry count stay in force and a failure keeps today's wording.
 */

export const MODEL_TIMEOUT_MS = 45_000;
export const MODEL_MAX_RETRIES = 2;

export const MODEL_BUSY_MESSAGE =
  "Sunny is busy right now and could not finish that answer. Please send it again in a moment.";

export function modelRequestOptions(): { timeout: number; maxRetries: number } | undefined {
  if (!modelRetryEnabled()) return undefined;
  return { timeout: MODEL_TIMEOUT_MS, maxRetries: MODEL_MAX_RETRIES };
}

/**
 * The busy error, when the flag is on and the API said it is overloaded; else null, so the caller keeps its own
 * failure line. Shared by call-claude's path (`modelUnavailable`) and the agent loop (29 Nov 2026: the loop, which
 * every manager uses, still gave its generic line for an overloaded model).
 */
export function modelBusyError(error: unknown): AiError | null {
  return modelRetryEnabled() && isOverloaded(error) ? new AiError("model_failed", MODEL_BUSY_MESSAGE, 503) : null;
}

export function modelUnavailable(error: unknown): AiError {
  const busy = modelBusyError(error);
  if (busy) return busy;
  return new AiError(
    "model_failed",
    "Sunny could not reach the language model. No answer was generated.",
    502,
  );
}

/** A 529 or "overloaded_error" from either client (the AI SDK says `statusCode`): ai-error-facts.ts. */
function isOverloaded(error: unknown): boolean {
  return isOverloadedError(error);
}
