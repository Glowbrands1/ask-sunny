import { expect, vi } from "vitest";

import { REVIEWS_SYNC_SCHEDULE } from "@/lib/reviews/sync-schedule";

import { KEARNEY, STAFF, type ReplayCase } from "./cases";

/**
 * ============================================================================
 * "WHEN DOES IT SYNC" — THE CHAT IS GIVEN THE SCHEDULE THE GOOGLE REVIEWS PAGE SHOWS (Pau, 18 Dec 2026)
 * ============================================================================
 *
 * Pau asked "when does it sync", then "can we put a red note on top for that". The Google Reviews page now shows the
 * schedule in a red note above the month goal (`REVIEWS_SYNC_SCHEDULE`). The chat's Google reviews block gives the
 * model the same words, so a manager asking in chat gets the page's answer, not a guess.
 */

const QUESTION = "When do the Google reviews sync? How often do the review numbers update?";

export const DEC18_GOOGLE_REVIEWS_SYNC_SCHEDULE_CASES: ReplayCase[] = [
  {
    id: "dec18-google-reviews-sync-schedule",
    title: `"${QUESTION}": the Google reviews block carries the page's sync schedule`,
    report: 'Pau, 18 Dec 2026: "when does it sync" / "can we put a red note on top for that"',
    status: "fixed",
    async run(t) {
      vi.setSystemTime(new Date("2026-12-18T18:00:00Z"));
      t.directory(STAFF);
      t.as("salon_director", KEARNEY);
      t.reviewsOnFile!();
      await t.thread().say(QUESTION);
      const data = t.lastReportData?.() ?? "";
      expect(data).toContain("GOOGLE REVIEWS");
      expect(data).toContain("Checks Google for new reviews every hour (1:45, 2:45, 3:45…)") /* reworded on purpose: Pau, 18 Dec 2026, "what does this mean" about ":45" */;
      expect(REVIEWS_SYNC_SCHEDULE).toContain("every hour");
    },
  },
  {
    id: "dec18-google-reviews-totals-by-week",
    title: '"Show me the google review totals by week": the months section carries the page\'s "By week" view per salon',
    report: 'Pau, 18 Dec 2026: "i need to see totals for the week then the month … maybe a picklist"',
    status: "fixed",
    async run(t) {
      vi.setSystemTime(new Date("2026-12-18T18:00:00Z"));
      t.directory(STAFF);
      t.as("salon_director", KEARNEY);
      t.reviewsOnFile!();
      await t.thread().say("Show me the google review totals by week for my salon");
      const data = t.lastReportData?.() ?? "";
      expect(data).toContain('By week (the page\'s "By week" view');
      expect(data).toMatch(/\(store 143\): [A-Z][a-z]{2} \d+ \d+, .* 13-week total \d+\./);
    },
  },
];
