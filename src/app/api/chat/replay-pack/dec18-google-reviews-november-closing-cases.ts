import { expect, vi } from "vitest";

import { GOOGLE_REVIEW_LOCATIONS } from "@/lib/reviews/store-codes";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext, type ReviewsOnFile } from "./cases";
import { lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * "A 1–2 DAY BUFFER / MONTH-END CLOSE SYNC" (managers, 11 and 18 Dec 2026)
 * ============================================================================
 *
 * A month closed at 00:00 Central on the 1st, so on 1–2 Dec the app showed November as final while Google could still
 * remove reviews counted in it (10 Dec: November read 10+ for salons that finished below 10). With
 * GOOGLE_REVIEWS_CLOSE_BUFFER_ENABLED on, for the first 2 days of December November is "Closing — final on Dec 3"
 * (`lib/reviews/close-buffer.ts`): the chat block and the loop's read_reviews say so, and tell the model the figure
 * can still change. Off (production today), the reply data is as before. Fixture: invented counts on the real listing
 * codes; the manager's question is asked on 2 Dec.
 */

const FLAG = "GOOGLE_REVIEWS_CLOSE_BUFFER_ENABLED";
const QUESTION = "is november final for google reviews yet?";
const REPORT = 'Managers, 11 and 18 Dec 2026: "a 1–2 day buffer / month-end close sync" for Google Reviews';

function onFile(): ReviewsOnFile {
  return {
    today: "2026-12-02",
    counted: GOOGLE_REVIEW_LOCATIONS.flatMap((listing) =>
      Array.from({ length: 7 }, (_, i) => ({
        id: `${listing.storeCode}-nov-${i}`,
        store_code: listing.storeCode,
        counted_at: `2026-11-${String(3 + i).padStart(2, "0")}T18:00:00Z`,
      })),
    ),
  };
}

function start(t: ReplayContext) {
  // Noon Central, 2 Dec: inside the 2-day buffer.
  vi.setSystemTime(new Date("2026-12-02T18:00:00Z"));
  t.directory(STAFF);
  t.as("salon_director", KEARNEY);
  t.reviewsOnFile!(onFile());
  return t.thread();
}

const flagOn = () => process.env[FLAG] === "true";

export const DEC18_GOOGLE_REVIEWS_NOVEMBER_CLOSING_CASES: ReplayCase[] = [
  {
    id: "dec18-google-reviews-november-closing",
    title: `"${QUESTION}" on 2 Dec: November's figures reach the model; with the flag on, that November is closing, final on Dec 3`,
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      await start(t).say(QUESTION);
      const data = t.lastReportData?.() ?? "";
      expect(data, "November was not given").toContain("GOOGLE REVIEWS — L3, L6, YTD AND MONTH BY MONTH");
      expect(data).toMatch(/\(store 143, this manager's salon\):[^\n]*\bNov 7\b/);
      if (!flagOn()) {
        // Production today: nothing says November is closing.
        expect(data).not.toContain("CLOSING");
        expect(data).not.toContain("Closing — final on");
        return;
      }
      expect(data, "the closing status did not reach the model").toContain("Nov is CLOSING, not final (Closing — final on Dec 3).");
      expect(data).toContain("It becomes final on Dec 3 (00:00 Central)");
      expect(data).toMatch(/\(store 143, this manager's salon\):[^\n]*\bNov 7 \(closing, not final\)/);
      expect(data).toContain("A month written here as CLOSING is not final");
    },
  },
  {
    id: "dec18-google-reviews-november-closing-agent-loop",
    title: `the tool loop: "${QUESTION}" on 2 Dec: read_reviews gives November; with the flag on, months.closing too`,
    report: REPORT,
    status: "fixed",
    fixFlags: ["AGENT_LOOP_ENABLED", FLAG],
    async run(t) {
      if (!t.loopOn?.()) return;
      const thread = start(t);
      const model = loopStandIn((view: LoopView) =>
        lastResult(view, "read_reviews") ? { text: "Here is what the app shows." } : { tool: "read_reviews", input: { period: "November" } },
      );
      t.loopModel!(model);
      await thread.say(QUESTION);
      const output = model.views.flatMap((view) => view.results.filter((result) => result.tool === "read_reviews")).at(-1)?.output ?? {};
      const months = (output.months ?? {}) as {
        salons?: { by_month?: Record<string, number> }[];
        closing?: { month?: string; status?: string; label?: string; final_on?: string; note?: string };
      };
      expect(months.salons, "read_reviews gave no month-by-month figures").toHaveLength(1);
      expect(months.salons![0]!.by_month?.["2026-11"]).toBe(7);
      if (!flagOn()) {
        expect(months).not.toHaveProperty("closing");
        return;
      }
      expect(months.closing, "months.closing did not reach the model").toMatchObject({
        month: "2026-11",
        status: "closing",
        label: "Closing — final on Dec 3",
        final_on: "2026-12-03",
      });
      expect(months.closing!.note).toContain("can still change");
    },
  },
];
