import { afterEach, describe, expect, it, vi } from "vitest";

import { recheckRecentMonthsCutoff } from "@/lib/reviews/apify/recheck";
import { removalPlan, type HeldReview } from "@/lib/reviews/apify/removed";
import type { RemovedCountedRow } from "@/lib/reviews/closed-month-changes";
import { goalContext } from "@/lib/reviews/goal";
import { monthlyProgress } from "@/lib/reviews/monthly-progress";
import { GOOGLE_REVIEW_LOCATIONS } from "@/lib/reviews/store-codes";
import type { LocationRollup } from "@/lib/reviews/types";

import { appConfig } from "./agent-loop/app-config";
import { dataToolSpecs, readReviews } from "./agent-loop/data-tools";
import { loadGoogleReviewsChatBlock } from "./google-reviews-chat-read";

/**
 * ============================================================================
 * "THE ASK SUNNY SCREENSHOT SHOWED ALL SALONS AT 10+ NOVEMBER GOOGLE REVIEWS, BUT SEVERAL FINISHED BELOW THE MINIMUM"
 * ============================================================================
 *
 * Two District Managers and a Regional Director of Operations, 10 Dec 2026. The Regional Director was right: 12 of 15
 * salons finished November below 10. Two causes, two default-off flags:
 *
 *   A. GOOGLE_REVIEWS_RECHECK_RECENT_MONTHS_ENABLED. A daily run's cutoff had moved past 19 Nov, so the burst of 5★
 *      reviews Google removed was never re-read, and `removalPlan` (which judges only what a run read) kept counting
 *      it: November read 12 at the Kearney listing where Google showed 6. With the flag, a daily run re-reads November.
 *   B. GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED. Once a run found the removals (5 Dec), November dropped to 6 with
 *      nothing to say why. With the flag, the chat and read_reviews say how many reviews counted in November Google
 *      removed after Nov 30, and that the figure is after Google's removals.
 *
 * Fixture: the Kearney listing (store 143), invented counts. 6 ordinary November reviews, and 6 from the 19 Nov burst.
 */
const REPORT =
  "the Ask Sunny screenshot showed all salons at 10+ November Google reviews, but several finished below the minimum";
const QUESTION = "how many google reviews did each salon get in november?";
const RECHECK = "GOOGLE_REVIEWS_RECHECK_RECENT_MONTHS_ENABLED";
const CLOSED = "GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED";
const TODAY = "2026-12-10";
const STORE = "143";

const ordinary = Array.from({ length: 6 }, (_, i) => ({ id: `nov-${i}`, publishedAt: `2026-11-0${i + 2}T18:00:00.000Z` }));
const burst = Array.from({ length: 6 }, (_, i) => ({ id: `burst-${i}`, publishedAt: `2026-11-19T10:02:0${i}.000Z` }));
const december = [{ id: "dec-0", publishedAt: "2026-12-02T15:00:00.000Z" }];

afterEach(() => {
  delete process.env[RECHECK];
  delete process.env[CLOSED];
});

/* ------------------------------------------------------------------ A: the daily run re-reads November -- */

describe(`A, the daily run: "${REPORT}"`, () => {
  /** What a daily run on 3 Dec judges, with the cutoff it sends. Google no longer shows the burst. */
  function run(since: string | null) {
    const held: HeldReview[] = [...ordinary, ...burst, ...december].map((review) => ({ externalReviewId: review.id, storeCode: STORE, publishedAt: review.publishedAt, removed: false }));
    // Apify returns what Google shows after `since`, newest first.
    const returned = [...ordinary, ...december]
      .filter((review) => since === null || review.publishedAt > since)
      .map((review) => ({ externalReviewId: review.id, storeCode: STORE, publishedAt: review.publishedAt }));
    const plan = removalPlan({ held, returned, storeCodes: [STORE], since, limitPerLocation: 60 });
    const live = held.filter((review) => !plan.remove.includes(review.externalReviewId));
    const november = live.filter((review) => review.publishedAt!.startsWith("2026-11")).length;
    return { plan, november };
  }

  const now = Date.parse("2026-12-03T12:00:00.000Z");
  const productionCutoff = "2026-12-02T09:00:00.000Z"; // the newest live review less the overlap, as on 1–4 Dec

  it("without the recheck (production): the run never re-reads November, so the removed burst still counts (12, 'at 10+')", () => {
    const { plan, november } = run(productionCutoff);
    expect(plan.remove).toEqual([]);
    expect(november).toBe(12);
  });

  it("with the recheck: the run re-reads from 1 Nov (Central), marks the 6 Google removed, and November is 6, below the minimum", () => {
    const since = recheckRecentMonthsCutoff(productionCutoff, now);
    expect(since).toBe("2026-11-01T05:00:00.000Z");
    const { plan, november } = run(since);
    expect([...plan.remove].sort()).toEqual(burst.map((review) => review.id).sort());
    expect(plan.refused).toBeNull();
    expect(november).toBe(6);
  });
});

/* -------------------------------------------------------- B: the closed month says what changed after it -- */

const counted = ordinary.map((review) => ({ id: review.id, store_code: STORE, counted_at: review.publishedAt }));
const removed: RemovedCountedRow[] = burst.map((review) => ({ id: review.id, store_code: STORE, counted_at: review.publishedAt, removed_from_google_at: "2026-12-05T12:10:00.000Z" }));
const readRemoved = vi.fn(async () => removed);

vi.mock("@/lib/config/server-env", () => ({ supabaseReadiness: () => ({ ready: true, missing: [] }) }));

const location = (storeCode: string): LocationRollup => {
  const listing = GOOGLE_REVIEW_LOCATIONS.find((entry) => entry.storeCode === storeCode)!;
  return {
    storeCode,
    locationName: listing.googleLabel,
    district: null,
    salonNumber: listing.salonNumber,
    listingState: "verified",
    anchorReviewId: `a-${storeCode}`,
    anchorReviewer: null,
    historical: 0,
    reviewsThisWeek: 1,
    qualifyingThisWeek: 1,
    lastWeek: 1,
    qualifyingLastWeek: 1,
    qualifyingMonthToDate: 1,
    unanswered: 0,
    criticalOpen: 0,
    averageRating: 4.5,
    total: 10,
  } as LocationRollup;
};
const snapshot = {
  empty: false,
  lastSyncAt: new Date().toISOString(),
  locations: [location(STORE), location("307")],
  goal: goalContext(TODAY, 10),
  currentWeek: "2026-12-06",
  previousWeek: "2026-11-29",
};

vi.mock("@/lib/reviews/queries", () => ({
  loadReviewsSnapshot: async () => snapshot,
  loadReviewFeed: async () => ({ reviews: [], total: 0, truncated: false }),
  loadMonthlyProgressRows: async () => ({ counted, posted: [], countingFrom: new Map() }),
  loadRemovedAfterCloseRows: () => readRemoved(),
}));

describe(`B, what the AI is told: "${REPORT}"`, () => {
  const block = () => loadGoogleReviewsChatBlock({ question: QUESTION, role: "owner", scope: null, now: new Date(`${TODAY}T18:00:00Z`) });

  it("off (production): November is 6, after Google's removals, and nothing says so; the removed reviews are not read", async () => {
    readRemoved.mockClear();
    const text = (await block())?.text ?? "";
    expect(text).toMatch(/\(store 143\): [^\n]*\bNov 6\b/);
    expect(text).not.toMatch(/removed by google/i);
    expect(readRemoved).not.toHaveBeenCalled();
  });

  it("on: the chat block says 6 reviews counted in November were removed by Google after Nov 30, and to say the figure is after removals", async () => {
    process.env[CLOSED] = "true";
    const text = (await block())?.text ?? "";
    expect(text).toMatch(/\(store 143\): [^\n]*\bNov 6\b/);
    expect(text).toContain("(store 143): Nov: 6 removed by Google after Nov 30.");
    expect(text).toContain("(store 307): none.");
    expect(text).toContain("A closed month's figure is after Google's removals.");
  });

  async function readReviewsMonths() {
    const deps = {
      supabaseReady: async () => true,
      loadReviewsSnapshot: async () => snapshot as never,
      loadReviewFeed: async () => ({ reviews: [], total: 0, truncated: false }) as never,
      loadMonthlyProgress: async (codes: readonly string[]) => {
        const { readClosedMonthChanges } = await import("@/lib/reviews/closed-month-changes-read");
        return monthlyProgress(counted, codes, TODAY, undefined, await readClosedMonthChanges(TODAY));
      },
    };
    const result = (await readReviews(
      { actor: { role: "owner", scope: null }, question: QUESTION, scopeId: "s", today: TODAY } as never,
      { salon: "Kearney", period: "November" },
      deps as never,
    )) as { months?: { note: string; salons: { by_month: Record<string, number>; removed_after_close?: Record<string, number> }[] } };
    return result.months!;
  }

  it("off (production): read_reviews and its description are as before", async () => {
    const months = await readReviewsMonths();
    expect(months.salons[0]!.by_month["2026-11"]).toBe(6);
    expect(months.salons[0]).not.toHaveProperty("removed_after_close");
    expect(months.note).not.toContain("removed_after_close");
    const spec = dataToolSpecs(appConfig()).find((tool) => tool.name === "read_reviews")!;
    expect(spec.description).not.toContain("removed_after_close");
  });

  it("on: read_reviews returns removed_after_close for each closed month, and the tool description names it", async () => {
    process.env[CLOSED] = "true";
    const months = await readReviewsMonths();
    expect(months.salons[0]!.by_month["2026-11"]).toBe(6);
    expect(months.salons[0]!.removed_after_close?.["2026-11"]).toBe(6);
    expect(months.salons[0]!.removed_after_close).not.toHaveProperty("2026-12");
    expect(months.note).toContain("removed_after_close");
    expect(months.note).toContain("after Google's removals");
    const spec = dataToolSpecs(appConfig()).find((tool) => tool.name === "read_reviews")!;
    expect(spec.description).toContain("removed_after_close");
  });
});
