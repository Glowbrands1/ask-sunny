import { afterEach, describe, expect, it, vi } from "vitest";

import type { ChatMessage } from "@/types";

import { NO_ANSWER_AFTER_MS, UNANSWERED_TURN_MESSAGE, unansweredTurnNotice } from "./unanswered-turn";

/**
 * QA's silent-failure scan (29 Nov 2026), a production chat of 28 Nov: "how do I coach <P> who keeps showing up late"
 * (the person invented). The server answered in 26 s; the thread kept only her question, with nothing under it and no
 * way to ask again. She retyped it in a new chat a minute later.
 */
const QUESTION = "how do I coach Perrin Thistlecombe who keeps showing up late";
const SENT = "2026-11-28T13:06:01.338Z";
const sent = Date.parse(SENT);
const asked: ChatMessage = { id: "msg-1", role: "user", content: QUESTION, createdAt: SENT };
const answered: ChatMessage = { id: "msg-2", role: "assistant", content: "Perrin already has a Corrective Action Form on file …", createdAt: "2026-11-28T13:06:28.000Z" };

afterEach(() => vi.unstubAllEnvs());

describe("a question no answer reached says so (NEXT_PUBLIC_UNANSWERED_TURN_ASK_AGAIN_ENABLED)", () => {
  it("off (today): the reloaded thread shows her question and nothing under it", () => {
    expect(unansweredTurnNotice([asked], { busy: false, now: sent + 60_000, pageLoadedAt: sent + 30_000 })).toBeNull();
  });

  it("on: the page loaded after she asked, so no answer can still come — the failed-turn notice, with Try again for her own words", () => {
    vi.stubEnv("NEXT_PUBLIC_UNANSWERED_TURN_ASK_AGAIN_ENABLED", "1");
    const notice = unansweredTurnNotice([asked], { busy: false, now: sent + 60_000, pageLoadedAt: sent + 30_000 });
    expect(notice?.role).toBe("assistant");
    expect(notice?.error).toEqual({ kind: "unknown", message: UNANSWERED_TURN_MESSAGE, retryable: true, question: QUESTION });
  });

  it("on: the same page, waited on longer than any answer can take", () => {
    vi.stubEnv("NEXT_PUBLIC_UNANSWERED_TURN_ASK_AGAIN_ENABLED", "1");
    expect(unansweredTurnNotice([asked], { busy: false, now: sent + NO_ANSWER_AFTER_MS + 1, pageLoadedAt: sent - 600_000 })?.error?.question).toBe(QUESTION);
  });

  it("on: never while the answer is on its way, never just asked on this page, never under an answer", () => {
    vi.stubEnv("NEXT_PUBLIC_UNANSWERED_TURN_ASK_AGAIN_ENABLED", "1");
    expect(unansweredTurnNotice([asked], { busy: true, now: sent + 60_000, pageLoadedAt: sent + 30_000 })).toBeNull();
    expect(unansweredTurnNotice([asked], { busy: false, now: sent + 20_000, pageLoadedAt: sent - 600_000 })).toBeNull();
    expect(unansweredTurnNotice([asked, answered], { busy: false, now: sent + 600_000, pageLoadedAt: sent + 30_000 })).toBeNull();
    expect(unansweredTurnNotice([], { busy: false, now: sent, pageLoadedAt: 0 })).toBeNull();
  });
});
