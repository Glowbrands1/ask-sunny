import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * "google reviews" (production chat, 30 Dec 2026, 9:33 AM Central) was answered "The Google review figures couldn't be
 * pulled just now": the database stopped one slow read, which worked a second later. Here that read is stopped once;
 * the figures must still reach the model. Fixture: every listing has 6 qualifying reviews this month.
 */
const QUESTION = "google reviews";
const REPORT = `Production chat, 30 Dec 2026: "${QUESTION}" answered "The Google review figures couldn't be pulled just now"`;

function start(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-12-30T15:33:00Z"));
  t.directory(STAFF);
  t.as("salon_director", KEARNEY);
  t.reviewsReadTimesOut!(1);
  return t.thread();
}

export const DEC30_GOOGLE_REVIEWS_SLOW_READ_CASES: ReplayCase[] = [
  {
    id: "dec30-google-reviews-slow-read",
    title: `"${QUESTION}" while one read is stopped for taking too long: the figures still reach the model`,
    report: REPORT,
    status: "fixed",
    fixFlags: ["GOOGLE_REVIEWS_IN_CHAT_ENABLED"],
    async run(t) {
      await start(t).say(QUESTION);
      const data = t.lastReportData?.() ?? "";
      expect(data).not.toContain("The Google review figures could not be read just now.");
      expect(data, "the month's figures did not reach the model").toMatch(/store 143[^\n]*\b6\b/);
    },
  },
  {
    id: "dec30-google-reviews-slow-read-agent-loop",
    title: `the tool loop: "${QUESTION}" while one read is stopped for taking too long: read_reviews returns the figures`,
    report: REPORT,
    status: "fixed",
    fixFlags: ["AGENT_LOOP_ENABLED"],
    async run(t) {
      if (!t.loopOn?.()) return;
      const thread = start(t);
      const model = loopStandIn((view: LoopView) =>
        lastResult(view, "read_reviews") ? { text: "Here is what the app shows." } : { tool: "read_reviews", input: {} },
      );
      t.loopModel!(model);
      await thread.say(QUESTION);
      const output = model.views.flatMap((view) => view.results.filter((result) => result.tool === "read_reviews")).at(-1)?.output ?? {};
      expect(output).not.toHaveProperty("reason_code");
      expect(output.salons, "the month's figures did not reach the model").toMatchObject([{ name: "NE Kearney", count: 6, goal: 10 }]);
    },
  },
];
