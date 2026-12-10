import { expect, vi } from "vitest";

import { GOOGLE_REVIEW_LOCATIONS } from "@/lib/reviews/store-codes";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext, type ReviewsOnFile } from "./cases";
import { lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * NOVEMBER'S FIGURE DROPPED AFTER IT CLOSED, AND NOTHING SAID SO (two District Managers and a Regional Director, 10 Dec 2026)
 * ============================================================================
 *
 * The District Managers: "the Ask Sunny screenshot showed all salons at 10+ November Google reviews". The Regional
 * Director: "several finished below the minimum". She was right (12 of 15 below 10). A burst of 22 likely-fake 5★
 * reviews on 19 Nov at four salons stayed counted until a run on 5 Dec found Google had removed them; the month-by-month
 * figures read the live view, so November dropped (12 → 6, 11 → 6) with no notice, and screens from different days
 * disagreed.
 *
 * With production's flags (GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED off) the reply data is as before: November's
 * figures, after Google's removals, and nothing about them. With it on, the chat block and the loop's read_reviews
 * also say, per salon, how many reviews counted in November Google removed after Nov 30 (`removed_after_close`), and
 * tell the model to say the figure is after Google's removals. Fixture: invented counts on the real listing codes.
 */

const FLAG = "GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED";
const QUESTION = "how many google reviews did each salon get in november?";
const REPORT =
  'Two District Managers and a Regional Director of Operations, 10 Dec 2026: "the Ask Sunny screenshot showed all salons at 10+ November Google reviews, but several finished below the minimum"';

/** November per listing, after Google's removals (12 of 15 below 10), and those Google removed on 5 Dec. */
const NOVEMBER: Readonly<Record<string, { counted: number; removedAfterClose: number }>> = {
  "140": { counted: 8, removedAfterClose: 0 },
  "141": { counted: 9, removedAfterClose: 0 },
  "143": { counted: 6, removedAfterClose: 6 },
  "144": { counted: 7, removedAfterClose: 0 },
  "145": { counted: 5, removedAfterClose: 0 },
  "146": { counted: 9, removedAfterClose: 0 },
  "147": { counted: 6, removedAfterClose: 5 },
  "148": { counted: 4, removedAfterClose: 6 },
  "231": { counted: 7, removedAfterClose: 5 },
  "254": { counted: 10, removedAfterClose: 0 },
  "306": { counted: 8, removedAfterClose: 0 },
  "307": { counted: 12, removedAfterClose: 0 },
  "314": { counted: 9, removedAfterClose: 0 },
  "373": { counted: 11, removedAfterClose: 0 },
  "409": { counted: 3, removedAfterClose: 0 },
};

function onFile(): ReviewsOnFile {
  return {
    today: "2026-12-10",
    counted: GOOGLE_REVIEW_LOCATIONS.flatMap((listing) =>
      Array.from({ length: NOVEMBER[listing.storeCode]!.counted }, (_, i) => ({
        id: `${listing.storeCode}-nov-${i}`,
        store_code: listing.storeCode,
        counted_at: `2026-11-${String(2 + i).padStart(2, "0")}T18:00:00Z`,
      })),
    ),
    removed: GOOGLE_REVIEW_LOCATIONS.flatMap((listing) =>
      Array.from({ length: NOVEMBER[listing.storeCode]!.removedAfterClose }, (_, i) => ({
        id: `${listing.storeCode}-burst-${i}`,
        store_code: listing.storeCode,
        counted_at: "2026-11-19T10:02:00Z",
        removed_from_google_at: "2026-12-05T12:10:00Z",
      })),
    ),
  };
}

function start(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
  t.directory(STAFF);
  t.as("salon_director", KEARNEY);
  t.reviewsOnFile!(onFile());
  return t.thread();
}

const flagOn = () => process.env[FLAG] === "true";

export const DEC10_GOOGLE_REVIEWS_NOVEMBER_REMOVED_AFTER_CLOSE_CASES: ReplayCase[] = [
  {
    id: "dec10-google-reviews-november-removed-after-close",
    title: `"${QUESTION}": November's figures reach the model; with the flag on, so does what Google removed after Nov 30`,
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      await start(t).say(QUESTION);
      const data = t.lastReportData?.() ?? "";
      expect(data, "November was not given").toContain("GOOGLE REVIEWS — L3, L6, YTD AND MONTH BY MONTH");
      // The figures are after Google's removals, flag or no flag: Kearney finished November at 6, below 10.
      expect(data).toContain("(store 143, this manager's salon)");
      expect(data).toMatch(/\(store 143, this manager's salon\):[^\n]*\bNov 6\b/);
      if (!flagOn()) {
        // Production today: the reply data is unchanged, with nothing about removals.
        expect(data).not.toContain("removed by Google");
        expect(data).not.toContain("Removed by Google");
        return;
      }
      expect(data).toContain("Removed by Google after the month ended");
      expect(data).toContain("(store 143): Nov: 6 removed by Google after Nov 30.");
      expect(data).toContain("(store 147): Nov: 5 removed by Google after Nov 30.");
      expect(data).toContain("(store 307): none.");
      expect(data).toContain("A closed month's figure is after Google's removals.");
    },
  },
  {
    id: "dec10-google-reviews-november-removed-after-close-agent-loop",
    title: `the tool loop: "${QUESTION}": read_reviews gives November; with the flag on, removed_after_close too`,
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
      const months = (output.months ?? {}) as { note?: string; salons?: { by_month?: Record<string, number>; removed_after_close?: Record<string, number> }[] };
      expect(months.salons, "read_reviews gave no month-by-month figures").toHaveLength(1);
      expect(months.salons![0]!.by_month?.["2026-11"]).toBe(6);
      if (!flagOn()) {
        expect(months.salons![0]).not.toHaveProperty("removed_after_close");
        expect(months.note ?? "").not.toContain("removed_after_close");
        return;
      }
      expect(months.salons![0]!.removed_after_close?.["2026-11"], "removed_after_close did not reach the model").toBe(6);
      expect(months.salons![0]!.removed_after_close).not.toHaveProperty("2026-12");
      expect(months.note).toContain("removed_after_close");
    },
  },
];
