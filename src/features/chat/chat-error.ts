import { AiError } from "@/lib/ai/errors";
import { MODEL_BUSY_MESSAGE } from "@/lib/ai/model-retry";
import type { ChatTurnError } from "@/types";

/**
 * Turns whatever went wrong into something a salon manager can act on.
 *
 * Pure and exported so the mapping is testable without rendering anything. The
 * distinction that matters most is `retryable`: offering "Try again" on a
 * missing API key wastes the manager's time and teaches them to distrust the
 * button, so a configuration failure never offers one.
 *
 * No branch here ever falls back to answering. A failed turn stays a failed
 * turn — the alternative is a manager acting on a fabricated policy because a
 * service was down.
 */
export function toChatTurnError(error: unknown, question: string): ChatTurnError {
  const turn = chatTurnErrorFor(error, question);
  /*
   * WHAT THE FAILURE ENDED WITH, KEPT (silent-failure scan, 30 Nov 2026). A manager's "could not produce an answer"
   * came back in 0.8 s with nothing on the server's side, and the stored error said only "model_failed". The status
   * and code say which kind it was. Numbers and a code word; never the server's message or any content.
   */
  return error instanceof AiError ? { ...turn, status: error.status, code: error.code } : turn;
}

function chatTurnErrorFor(error: unknown, question: string): ChatTurnError {
  if (error instanceof AiError) {
    /*
     * THE SERVER'S AUTH REFUSAL ARRIVES AS AN AiError (silent-failure scan, 30 Nov 2026). `post` rebuilds every non-2xx
     * body as one, carrying the server's code, so a 401 "You are not signed in." fell to the default branch below and
     * read "Sunny could not produce an answer… try again" — a sentence about the model, for a login that had expired,
     * which asking again does not name. Ported from Ask Bubbles, which already maps it.
     */
    const code = error.code as string;
    if (code === "unauthenticated" || code === "forbidden" || code === "no_provider") {
      return {
        kind: "unauthenticated",
        message: error.message,
        retryable: false,
        question,
      };
    }
    switch (error.code) {
      case "not_configured":
        return {
          kind: "not_configured",
          message:
            error.missing.length > 0
              ? "Ask Sunny is not finished being set up, so it cannot answer yet. An administrator needs to add the missing configuration."
              : error.message,
          missing: error.missing,
          // A missing key is not fixed by asking again.
          retryable: false,
          question,
        };

      case "refused":
        return {
          kind: "model_failed",
          message: error.message,
          retryable: false,
          question,
        };

      case "truncated":
        // TRUNCATION_RETRY_ENABLED: cut off twice, nothing was shown. The
        // server's message says what was not done; asking again usually fits.
        return {
          kind: "model_failed",
          message: error.message,
          retryable: true,
          question,
        };

      case "retrieval_failed":
        return {
          kind: "retrieval_failed",
          message:
            "The company knowledge base could not be searched, so nothing was answered. Your question was not answered from memory.",
          retryable: true,
          question,
        };

      case "turn_unavailable":
        /*
         * NOTHING WAS ASKED, and saying so is the whole point of this branch.
         * Ask Sunny records every answer as a turn so it can be rated, and it
         * opens that record BEFORE calling the model — so a failure here means
         * the question never left the building. Retrying costs nothing and
         * usually works, because the common cause is a cold connection.
         */
        return {
          kind: "turn_unavailable",
          message:
            "Sunny could not start a recorded session, so your question was not sent. Nothing was lost — try again.",
          retryable: true,
          question,
        };

      case "bad_request":
        // 429 arrives as bad_request from the rate limiter.
        if (error.status === 429) {
          return {
            kind: "rate_limited",
            message: error.message,
            retryable: true,
            question,
          };
        }
        return {
          kind: "bad_request",
          message: error.message,
          retryable: false,
          question,
        };

      case "model_failed":
        // AI TIME LIMITS (QA, 14 Nov 2026): a call that ran out of time says so, in the server's short message.
        if (error.status === 504 && error.message) {
          return { kind: "model_failed", message: error.message, retryable: true, question };
        }
        // MODEL_RETRY_ENABLED (29 Nov 2026): an overloaded model says Sunny is busy and to send it again, in the server's words.
        if (error.status === 503 && error.message === MODEL_BUSY_MESSAGE) {
          return { kind: "model_failed", message: error.message, retryable: true, question };
        }
        return {
          kind: "model_failed",
          message:
            "Sunny could not produce an answer. Nothing was answered from memory — try again in a moment.",
          retryable: true,
          question,
        };
      default:
        return {
          kind: "model_failed",
          message:
            "Sunny could not produce an answer. Nothing was answered from memory — try again in a moment.",
          retryable: true,
          question,
        };
    }
  }

  if (error instanceof Error && error.name === "AuthError") {
    return {
      kind: "unauthenticated",
      message: error.message,
      retryable: false,
      question,
    };
  }

  return {
    kind: "unknown",
    message:
      "Something went wrong and no answer was produced. Try again, and tell an administrator if it keeps happening.",
    retryable: true,
    question,
  };
}

/** Short heading for the error card. Kept out of the component for testability. */
export function chatErrorTitle(kind: ChatTurnError["kind"]): string {
  switch (kind) {
    case "not_configured":
      return "Ask Sunny is not set up yet";
    case "unauthenticated":
      return "You are not signed in";
    case "retrieval_failed":
      return "The knowledge base could not be searched";
    case "rate_limited":
      return "Too many questions at once";
    case "bad_request":
      return "That question could not be sent";
    case "turn_unavailable":
      return "Your question was not sent";
    case "model_failed":
    case "unknown":
    default:
      return "No answer was produced";
  }
}
