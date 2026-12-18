import { describe, expect, it } from "vitest";

import { formatGoogleReviewsBlock } from "@/lib/ai/google-reviews-chat";
import { goalContext } from "@/lib/reviews/goal";
import type { LocationRollup } from "@/lib/reviews/types";

/*
 * Pau, 18 Dec 2026: "and the chat picks this google page right" / "all chat ai in the app" / "even the main or in L10
 * meeting". The main chat's Google reviews block gives each salon's older reviews (the page's tile for them was removed the same day)
 * and when the numbers update, as the page shows them. (Standard chat and the L10 meeting: data-tools.test.ts.)
 */
const salon = (storeCode: string, historical: number) =>
  ({
    storeCode,
    salonNumber: "0309",
    locationName: "Invented Salon",
    anchorReviewId: "anchor",
    qualifyingMonthToDate: 4,
    qualifyingThisWeek: 1,
    historical,
  }) as unknown as LocationRollup;

describe("the main chat's Google reviews block", () => {
  it("names each salon's older reviews and when the figures update", () => {
    const block = formatGoogleReviewsBlock({
      goal: goalContext("2026-12-18", 10),
      locations: [salon("143", 412), salon("141", 0)],
      ownStoreCodes: new Set(["143"]),
      lastSyncAt: "2026-12-18T11:45:00Z",
      now: new Date("2026-12-18T12:00:00Z"),
    });
    expect(block).toContain("412 older reviews held");
    expect(block).toContain("never in a weekly total or the goal");
    expect(block.match(/older reviews held/g)).toHaveLength(1);
    expect(block).toContain("Checks Google for new reviews every hour (1:45, 2:45, 3:45…)");
  });
});
