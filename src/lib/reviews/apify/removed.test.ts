import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { MAX_REMOVED_PER_RUN, removalPlan } = await import("./removed");

/**
 * Owner, 29 Nov 2026: "the 30 deleted review should be taken out of Sunny's count so the numbers match Google".
 * On 20 Nov about thirty 5-star reviews arrived in bursts and Google removed them; every daily run since asked for
 * reviews after 19 Nov 22:08 (limit 15 a salon) and never got them back. Invented review ids only.
 */
const SINCE = "2026-11-19T22:08:16.019Z";
const held = (id: string, storeCode: string, publishedAt: string | null, removed = false) => ({ externalReviewId: id, storeCode, publishedAt, removed });
const back = (id: string, storeCode: string, publishedAt: string | null) => ({ externalReviewId: id, storeCode, publishedAt });

describe("which held reviews a run finds gone from Google", () => {
  it("salon 147: the 20 Nov reviews the run did not return are marked, its older ones are not", () => {
    const plan = removalPlan({
      held: [held("r-old", "147", "2026-11-18T15:00:00Z"), held("r-burst-1", "147", "2026-11-20T04:02:00Z"), held("r-burst-2", "147", "2026-11-20T04:06:00Z")],
      returned: [],
      storeCodes: ["147"],
      since: SINCE,
      limitPerLocation: 15,
    });
    expect(plan.remove.sort()).toEqual(["r-burst-1", "r-burst-2"]);
    expect(plan.removedByStore).toEqual({ "147": 2 });
    expect(plan.refused).toBeNull();
  });

  it("a review the run returned is never marked, and one marked earlier that Google shows again is restored", () => {
    const plan = removalPlan({
      held: [held("r-live", "143", "2026-11-19T23:42:00Z"), held("r-back", "143", "2026-11-20T10:00:00Z", true), held("r-gone", "143", "2026-11-20T15:44:00Z")],
      returned: [back("r-live", "143", "2026-11-19T23:42:00Z"), back("r-back", "143", "2026-11-20T10:00:00Z")],
      storeCodes: ["143"],
      since: SINCE,
      limitPerLocation: 15,
    });
    expect(plan.remove).toEqual(["r-gone"]);
    expect(plan.restore).toEqual(["r-back"]);
  });

  it("a salon that hit the limit is judged only after its oldest returned review (older ones may not have fitted)", () => {
    const plan = removalPlan({
      held: [held("r-before-window", "144", "2026-11-21T00:00:00Z"), held("r-in-window", "144", "2026-11-25T00:00:00Z")],
      returned: [back("x1", "144", "2026-11-22T00:00:00Z"), back("x2", "144", "2026-11-28T00:00:00Z")],
      storeCodes: ["144"],
      since: SINCE,
      limitPerLocation: 2,
    });
    expect(plan.remove).toEqual(["r-in-window"]);
  });

  it("a run with no cutoff that returned nothing for a salon judges nothing there (an empty read is not proof)", () => {
    const plan = removalPlan({ held: [held("r1", "231", "2026-11-20T04:07:00Z")], returned: [], storeCodes: ["231"], since: null, limitPerLocation: 15 });
    expect(plan.remove).toEqual([]);
  });

  it("a review already marked, or with no publication time, is not marked again", () => {
    const plan = removalPlan({
      held: [held("r-marked", "409", "2026-11-20T04:27:00Z", true), held("r-undated", "409", null)],
      returned: [],
      storeCodes: ["409"],
      since: SINCE,
      limitPerLocation: 15,
    });
    expect(plan.remove).toEqual([]);
  });

  it(`more than ${MAX_REMOVED_PER_RUN} in one run marks none: a wholesale "removal" is far more likely a bad run`, () => {
    const many = Array.from({ length: MAX_REMOVED_PER_RUN + 1 }, (_, i) => held(`r${i}`, "140", "2026-11-25T00:00:00Z"));
    const plan = removalPlan({ held: [...many, held("r-back", "140", "2026-11-24T00:00:00Z", true)], returned: [back("r-back", "140", "2026-11-24T00:00:00Z")], storeCodes: ["140"], since: SINCE, limitPerLocation: 15 });
    expect(plan.remove).toEqual([]);
    expect(plan.refused).toBe(MAX_REMOVED_PER_RUN + 1);
    expect(plan.restore).toEqual(["r-back"]);
  });
});
