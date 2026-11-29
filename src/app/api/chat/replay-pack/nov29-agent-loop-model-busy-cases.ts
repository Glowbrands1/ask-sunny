import { expect, vi } from "vitest";

import { LOOP_FAILED_REPLY } from "@/lib/ai/agent-loop/replies";
import { MODEL_BUSY_MESSAGE } from "@/lib/ai/model-retry";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { loopStandIn } from "./loop-stand-in";

/**
 * ============================================================================
 * AN OVERLOADED MODEL IN THE AGENT LOOP SAYS "BUSY, SEND IT AGAIN" (the owner, 29 Nov 2026)
 * ============================================================================
 *
 * MODEL_RETRY_ENABLED gave the busy wording only on call-claude's older path. The agent loop, which every manager uses,
 * turned an overloaded 529 into its generic failure line. With the flag on, the loop now gives the same busy message
 * (`modelBusyError`); off, or for any other failure, its line is unchanged. Remy Calder is STAFF's invented person.
 */
const REPORT = "The owner (29 Nov 2026): the \"busy, try again\" message working in the agent loop too";
const SAID = "verbal CA for remy calder, she was 20 minutes late on 11/9/26";

function start(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-11-11T16:00:00Z"));
  t.directory(STAFF);
  t.as("salon_director", KEARNEY);
  return t.thread();
}

async function failureOf(t: ReplayContext): Promise<string | null> {
  const thread = start(t);
  t.loopModel!(loopStandIn(() => ({ fail: true, overloaded: true })));
  return thread.say(SAID).then(() => null, (error: unknown) => String((error as Error).message));
}

export const NOV29_AGENT_LOOP_MODEL_BUSY_CASES: ReplayCase[] = [
  {
    id: "nov29-agent-loop-overloaded-says-busy",
    title: "An overloaded model in the agent loop: the manager is told Sunny is busy and to send it again, not the generic failure line",
    report: REPORT,
    status: "fixed",
    fixFlags: ["AGENT_LOOP_ENABLED", "MODEL_RETRY_ENABLED"],
    async run(t) {
      if (!t.loopOn?.() || process.env.MODEL_RETRY_ENABLED !== "true") return;
      const failure = await failureOf(t);
      expect(failure, "an overloaded turn answered 200").not.toBeNull();
      expect(failure).toContain(MODEL_BUSY_MESSAGE);
      expect(failure).toMatch(/\b503\b/);
      expect(failure).not.toContain(LOOP_FAILED_REPLY);
    },
  },
  {
    id: "nov29-agent-loop-overloaded-flag-off-keeps-loop-line",
    title: "MODEL_RETRY_ENABLED off: an overloaded model in the agent loop keeps the loop's own failure line, as before",
    report: REPORT,
    status: "fixed",
    fixFlags: ["AGENT_LOOP_ENABLED"],
    async run(t) {
      if (!t.loopOn?.()) return;
      const saved = process.env.MODEL_RETRY_ENABLED;
      delete process.env.MODEL_RETRY_ENABLED;
      try {
        const failure = await failureOf(t);
        expect(failure, "an overloaded turn answered 200").not.toBeNull();
        expect(failure).toContain(LOOP_FAILED_REPLY);
        expect(failure).toMatch(/\b502\b/);
        expect(failure).not.toContain(MODEL_BUSY_MESSAGE);
      } finally {
        if (saved === undefined) delete process.env.MODEL_RETRY_ENABLED;
        else process.env.MODEL_RETRY_ENABLED = saved;
      }
    },
  },
];
