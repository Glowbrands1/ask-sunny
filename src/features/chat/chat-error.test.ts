import { describe, expect, it } from "vitest";

import { AiError } from "@/lib/ai/errors";
import { MODEL_BUSY_MESSAGE } from "@/lib/ai/model-retry";
import { chatErrorTitle, toChatTurnError } from "./chat-error";

/**
 * CHAT FAILURE STATES.
 *
 * Two properties matter here. First, `retryable` has to be right: offering
 * "Try again" on a missing API key wastes a manager's time and teaches them to
 * ignore the button. Second, no branch may ever soften a failure into something
 * that reads like an answer.
 */

const QUESTION = "What is the attendance policy?";

describe("toChatTurnError", () => {
  it("maps a configuration failure to a non-retryable state naming what is unset", () => {
    const turn = toChatTurnError(
      new AiError("not_configured", "…", 503, ["ANTHROPIC_API_KEY", "SUPABASE_SECRET_KEY"]),
      QUESTION,
    );

    expect(turn.kind).toBe("not_configured");
    // Asking again cannot conjure a key.
    expect(turn.retryable).toBe(false);
    expect(turn.missing).toEqual(["ANTHROPIC_API_KEY", "SUPABASE_SECRET_KEY"]);
  });

  it("maps a retrieval failure to a retryable state that says nothing was answered", () => {
    const turn = toChatTurnError(
      new AiError("retrieval_failed", "…", 502),
      QUESTION,
    );

    expect(turn.kind).toBe("retrieval_failed");
    expect(turn.retryable).toBe(true);
    // The manager must know the silence was not an answer from memory.
    expect(turn.message).toContain("not answered from memory");
  });

  it("maps a model failure to a retryable state", () => {
    const turn = toChatTurnError(new AiError("model_failed", "…", 502), QUESTION);
    expect(turn.kind).toBe("model_failed");
    expect(turn.retryable).toBe(true);
    expect(turn.message).toContain("Nothing was answered from memory");
  });

  it("MODEL_RETRY: keeps the server's busy message for an overloaded model, so the manager knows to send it again (29 Nov 2026)", () => {
    const turn = toChatTurnError(new AiError("model_failed", MODEL_BUSY_MESSAGE, 503), QUESTION);
    expect(turn).toMatchObject({ kind: "model_failed", message: MODEL_BUSY_MESSAGE, retryable: true });
    // Any other 503 model failure (the browser could not reach the app) keeps the generic line, as before.
    expect(toChatTurnError(new AiError("model_failed", "Ask Sunny could not be reached. Check your connection and try again.", 503), QUESTION).message).toContain("Nothing was answered from memory");
  });

  it("maps a rate limit to its own retryable state, not a generic failure", () => {
    const turn = toChatTurnError(
      new AiError("bad_request", "Too many requests. Try again in 42 seconds.", 429),
      QUESTION,
    );

    expect(turn.kind).toBe("rate_limited");
    expect(turn.retryable).toBe(true);
    expect(turn.message).toContain("42 seconds");
  });

  it("maps an ordinary bad request to a non-retryable state", () => {
    const turn = toChatTurnError(
      new AiError("bad_request", "That question is too long.", 400),
      QUESTION,
    );
    expect(turn.kind).toBe("bad_request");
    // Re-sending the same too-long question fails identically.
    expect(turn.retryable).toBe(false);
  });

  it("TRUNCATION_RETRY: maps an answer cut off twice to a retryable state that keeps the server's words", () => {
    const message = "Sunny ran out of room before finishing that answer, so it was not shown. Try asking for less at once, or split the question into parts.";
    const turn = toChatTurnError(new AiError("truncated", message, 502), QUESTION);
    expect(turn).toMatchObject({ kind: "model_failed", message, retryable: true });
  });

  it("maps a model refusal to a non-retryable state", () => {
    const turn = toChatTurnError(new AiError("refused", "Sunny could not…", 422), QUESTION);
    expect(turn.kind).toBe("model_failed");
    expect(turn.retryable).toBe(false);
  });

  it("maps an authorization failure without offering a retry", () => {
    const authError = new Error("You are not signed in.");
    authError.name = "AuthError";

    const turn = toChatTurnError(authError, QUESTION);
    expect(turn.kind).toBe("unauthenticated");
    expect(turn.retryable).toBe(false);
  });

  it("handles a network failure and anything else unrecognised", () => {
    const turn = toChatTurnError(new TypeError("Failed to fetch"), QUESTION);
    expect(turn.kind).toBe("unknown");
    expect(turn.retryable).toBe(true);
    expect(turn.message).toContain("no answer was produced");
  });

  it("always carries the question back so retry can resend it", () => {
    for (const error of [
      new AiError("model_failed", "…", 502),
      new AiError("not_configured", "…", 503),
      new Error("anything"),
    ]) {
      expect(toChatTurnError(error, QUESTION).question).toBe(QUESTION);
    }
  });

  it("never produces a message that could be mistaken for an answer", () => {
    const errors = [
      new AiError("not_configured", "…", 503, ["ANTHROPIC_API_KEY"]),
      new AiError("retrieval_failed", "…", 502),
      new AiError("model_failed", "…", 502),
      new Error("boom"),
    ];

    for (const error of errors) {
      const turn = toChatTurnError(error, QUESTION);
      // Every failure states that nothing was answered, or names the fault.
      expect(turn.message.length).toBeGreaterThan(20);
      expect(turn.kind).not.toBe("grounded");
    }
  });
});

describe("chatErrorTitle", () => {
  it("gives every failure kind a distinct, plain-language heading", () => {
    const kinds = [
      "not_configured",
      "unauthenticated",
      "retrieval_failed",
      "rate_limited",
      "bad_request",
      "model_failed",
      "unknown",
    ] as const;

    const titles = kinds.map(chatErrorTitle);
    for (const title of titles) {
      expect(title.length).toBeGreaterThan(3);
      // No error codes or jargon in front of a salon manager.
      expect(title).not.toMatch(/[_]|error|exception/i);
    }
    // model_failed and unknown deliberately share a heading; the rest differ.
    expect(new Set(titles).size).toBe(kinds.length - 1);
  });
});

/**
 * SILENT-FAILURE SCAN, 30 NOV 2026. A manager making an exit form wrote
 * "resignation, immediate resignation on firday 11/27" and got "Sunny could not produce an answer" 0.8 s later,
 * with nothing in the server's logs or turns. The stored error said only "model_failed", so nobody could say what
 * had failed. The error now keeps the status and code the request ended with (diagnostic only; the text is as before).
 */
describe("toChatTurnError keeps what the failure ended with", () => {
  const SAID = "resignation, immediate resignation on firday 11/27";

  async function failureOf(response: () => Response | Promise<Response>): Promise<unknown> {
    const { ClaudeProvider } = await import("@/lib/ai/claude-provider");
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => response()) as typeof fetch;
    try {
      const request = { question: SAID, mode: "standard", history: [], context: { userName: "Manager", locationName: "Salon" } };
      await new ClaudeProvider().ask(request as never);
      return null;
    } catch (caught) {
      return caught;
    } finally {
      globalThis.fetch = realFetch;
    }
  }

  it("a server exception: 500 and the code 'internal'", async () => {
    const caught = await failureOf(() => Response.json({ error: "Something went wrong. Nothing was answered or saved.", code: "internal" }, { status: 500 }));
    expect(toChatTurnError(caught, SAID)).toMatchObject({ kind: "model_failed", status: 500, code: "internal", question: SAID, retryable: true });
  });

  it("a reply with no body at all: the status it ended with", async () => {
    const caught = await failureOf(() => new Response("", { status: 502 }));
    expect(toChatTurnError(caught, SAID)).toMatchObject({ kind: "model_failed", status: 502, code: "model_failed" });
  });

  it("a request that never arrived: 503 and the connection message is not shown", async () => {
    const realFetch = globalThis.fetch;
    const { ClaudeProvider } = await import("@/lib/ai/claude-provider");
    globalThis.fetch = (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch;
    try {
      const caught = await new ClaudeProvider().ask({ question: SAID, mode: "standard", history: [], context: { userName: "Manager", locationName: "Salon" } } as never).catch((error: unknown) => error);
      const turn = toChatTurnError(caught, SAID);
      expect(turn).toMatchObject({ kind: "model_failed", status: 503, code: "model_failed" });
      // The text a manager reads is unchanged.
      expect(turn.message).toContain("Nothing was answered from memory");
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("an expired login (a 401) says so, with its status and code, and is not a model failure", async () => {
    const caught = await failureOf(() => Response.json({ error: "You are not signed in.", code: "unauthenticated" }, { status: 401 }));
    const turn = toChatTurnError(caught, SAID);
    expect(turn).toMatchObject({ kind: "unauthenticated", message: "You are not signed in.", retryable: false, status: 401, code: "unauthenticated", question: SAID });
    expect(turn.message).not.toContain("could not produce an answer");
  });

  it("only a status and a code are added: nothing else about the failure, and no new fields for other errors", () => {
    const turn = toChatTurnError(new AiError("model_failed", "secret detail from the server", 500), SAID);
    expect(Object.keys(turn).sort()).toEqual(["code", "kind", "message", "question", "retryable", "status"]);
    expect(JSON.stringify(turn)).not.toContain("secret detail");
    expect(toChatTurnError(new Error("boom"), SAID)).not.toHaveProperty("status");
  });
});
