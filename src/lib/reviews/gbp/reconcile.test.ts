import { describe, expect, it } from "vitest";

import type { OfficialReview } from "./normalise";
import { reconcileLocation, type StoredReview } from "./reconcile";

const T = "2026-10-01T15:00:00.000Z";
const official = (id: string, over: Partial<OfficialReview> = {}): OfficialReview => ({
  gbpReviewId: id,
  gbpReviewName: `accounts/1/locations/2/reviews/${id}`,
  storeCode: "306",
  reviewerName: "Sarah Miller",
  rating: 5,
  comment: "Loved it",
  comparableText: "Loved it",
  createTime: T,
  updateTime: T,
  replyText: null,
  replyUpdateTime: null,
  ...over,
});
const stored = (id: string, over: Partial<StoredReview> = {}): StoredReview => ({
  id,
  externalReviewId: `ext-${id}-${"x".repeat(60)}`,
  gbpReviewId: null,
  reviewerName: "Sarah Miller",
  rating: 5,
  reviewText: "Loved it",
  googleAbsoluteDate: T,
  hasOwnerResponse: false,
  ownerResponseText: null,
  ...over,
});
const kinds = (plan: ReturnType<typeof reconcileLocation>) => plan.decisions.map((d) => d.kind);

describe("reconcileLocation", () => {
  it("auto-matches a review whose name, rating, text and timestamp all agree and are unique", () => {
    const plan = reconcileLocation([official("GBP00001")], [stored("a")]);
    expect(plan.decisions[0]).toMatchObject({ kind: "auto_match", stored: { id: "a" } });
    expect(plan.unmatchedStored).toEqual([]);
  });

  it("absorbs a scraper timestamp off by hours when the text is identical", () => {
    const plan = reconcileLocation([official("GBP00001")], [stored("a", { googleAbsoluteDate: "2026-10-01T09:00:00.000Z" })]);
    expect(kinds(plan)).toEqual(["auto_match"]);
  });

  it("requires a tight timestamp when there is no text to corroborate", () => {
    const noText = { comment: null, comparableText: null };
    const tight = reconcileLocation([official("GBP00001", noText)], [stored("a", { reviewText: null, googleAbsoluteDate: "2026-10-01T15:01:00.000Z" })]);
    expect(kinds(tight)).toEqual(["auto_match"]);
    /*
     * Changed on purpose (QA, 18 Dec 2026): 6 hours off is no longer a person's
     * call when it is the one same-name, same-rating row (a twin, see below).
     * Two such rows still are.
     */
    const loose = reconcileLocation([official("GBP00001", noText)], [stored("a", { reviewText: null, googleAbsoluteDate: "2026-10-01T09:00:00.000Z" })]);
    expect(loose.decisions[0]).toMatchObject({ kind: "auto_match", evidence: expect.arrayContaining(["only_review_by_this_person"]) });
    const two = reconcileLocation(
      [official("GBP00001", noText)],
      [stored("a", { reviewText: null, googleAbsoluteDate: "2026-10-01T09:00:00.000Z" }), stored("b", { reviewText: null, googleAbsoluteDate: "2026-10-03T09:00:00.000Z" })],
    );
    expect(kinds(two)).toEqual(["needs_review"]);
  });

  /*
   * Changed on purpose, QA 18 Dec 2026: an undated row that is the ONLY row with
   * the same name, rating and text is that review (Google allows one review per
   * person per listing); 143 held a review only this way. Two such rows, or a
   * different rating, still go to a person (below).
   */
  it("matches an undated row only when it is the one twin on both sides; otherwise a person decides", () => {
    const one = reconcileLocation([official("GBP00001")], [stored("a", { googleAbsoluteDate: null })]);
    expect(one.decisions[0]).toMatchObject({ kind: "auto_match", stored: { id: "a" }, evidence: expect.arrayContaining(["no_timestamp_only_candidate"]) });
    const two = reconcileLocation([official("GBP00001")], [stored("a", { googleAbsoluteDate: null }), stored("b", { googleAbsoluteDate: null })]);
    expect(two.decisions[0]).toMatchObject({ kind: "needs_review", reasons: expect.arrayContaining(["no_timestamp_on_existing"]) });
    const rating = reconcileLocation([official("GBP00001", { rating: 4 })], [stored("a", { googleAbsoluteDate: null })]);
    expect(kinds(rating)).toEqual(["needs_review"]);
  });

  it("a dated twin wins over an undated copy, which is left for removal", () => {
    const plan = reconcileLocation([official("GBP00001")], [stored("a"), stored("b", { googleAbsoluteDate: null, reviewText: null })]);
    expect(plan.decisions[0]).toMatchObject({ kind: "auto_match", stored: { id: "a" } });
    expect(plan.unmatchedStored.map((r) => r.id)).toEqual(["b"]);
  });

  it("declares a review new only when nothing stored resembles it", () => {
    const plan = reconcileLocation(
      [official("GBP00001")],
      [stored("a", { reviewerName: "Someone Else", reviewText: "Different", rating: 2, googleAbsoluteDate: "2025-01-01T00:00:00.000Z" })],
    );
    expect(kinds(plan)).toEqual(["new"]);
    expect(plan.unmatchedStored.map((s) => s.id)).toEqual(["a"]);
  });

  it("does not file a duplicate when the name format differs (Sarah M vs Sarah Miller)", () => {
    const plan = reconcileLocation([official("GBP00001")], [stored("a", { reviewerName: "Sarah M" })]);
    expect(kinds(plan)).toEqual(["needs_review"]);
    expect(plan.decisions[0]).toMatchObject({ reasons: expect.arrayContaining(["name_differs"]) });
  });

  it("sends an edited rating to review rather than overwriting or duplicating", () => {
    const plan = reconcileLocation([official("GBP00001", { rating: 3 })], [stored("a")]);
    expect(plan.decisions[0]).toMatchObject({ kind: "needs_review", reasons: expect.arrayContaining(["rating_differs"]) });
  });

  it("refuses to choose between two identical stored candidates", () => {
    const plan = reconcileLocation([official("GBP00001")], [stored("a"), stored("b")]);
    expect(plan.decisions[0]).toMatchObject({ kind: "needs_review", reasons: expect.arrayContaining(["multiple_candidates"]) });
  });

  it("refuses when two official reviews contend for one stored row", () => {
    const plan = reconcileLocation([official("GBP00001"), official("GBP00002")], [stored("a")]);
    expect(kinds(plan)).toEqual(["needs_review", "needs_review"]);
    expect(plan.decisions[0]).toMatchObject({ reasons: expect.arrayContaining(["candidate_claimed_by_another_review"]) });
  });

  it("two same-name same-rating reviews on different days stay separate", () => {
    const plan = reconcileLocation(
      [official("GBP00001", { createTime: "2026-10-01T15:00:00.000Z" }), official("GBP00002", { createTime: "2026-10-20T15:00:00.000Z", comment: "Back again", comparableText: "Back again" })],
      [stored("a"), stored("b", { reviewText: "Back again", googleAbsoluteDate: "2026-10-20T15:00:00.000Z" })],
    );
    expect(plan.decisions.map((d) => d.kind === "auto_match" && d.stored.id)).toEqual(["a", "b"]);
  });

  it("recognises an already-linked review by its official id", () => {
    const plan = reconcileLocation([official("GBP00001")], [stored("a", { gbpReviewId: "GBP00001", reviewerName: "Different" })]);
    expect(plan.decisions[0]).toMatchObject({ kind: "linked", method: "exact_id" });
  });

  it("recognises a review previously filed under the official id itself", () => {
    const plan = reconcileLocation([official("GBP00001")], [stored("a", { externalReviewId: "GBP00001" })]);
    expect(kinds(plan)).toEqual(["linked"]);
  });

  it("a linked row is never a candidate for another official review", () => {
    const plan = reconcileLocation([official("GBP00001"), official("GBP00002")], [stored("a", { gbpReviewId: "GBP00001" })]);
    expect(kinds(plan)).toEqual(["linked", "new"]);
  });

  it("reports discrepancies for matched pairs instead of overwriting", () => {
    const plan = reconcileLocation(
      [official("GBP00001", { replyText: "Thank you" })],
      [stored("a")],
    );
    expect(plan.discrepancies).toEqual([expect.objectContaining({ field: "owner_reply", stored: null, official: "Thank you" })]);
  });

  it("is deterministic: the same inputs give the same plan", () => {
    const args = [[official("GBP00001"), official("GBP00002", { reviewerName: "Zed" })], [stored("a"), stored("b", { reviewerName: "Zed" })]] as const;
    expect(JSON.stringify(reconcileLocation(...args))).toBe(JSON.stringify(reconcileLocation(...args)));
  });
});

/*
 * "i dont want any discrepancies" (Pau, 17 Dec 2026). QA found 102 Google
 * reviews in needs review that were the review the app already held: Apify had
 * dated an EDITED review by its edit (307: posted 31 Oct, held as 26 Nov, so it
 * counted in November), kept Google's line breaks as <br>, or held the text
 * before the customer edited it. Google allows one review per person per
 * listing, so the same exact name and rating on a dated row is the same review.
 */
describe("edited reviews (QA, 17 Dec 2026)", () => {
  it("307: identical text, Apify dated it by the 26 Nov edit — matched, not sent to a person", () => {
    const text = "Amazing customer service. I’m taking that back. Mostly good service";
    const plan = reconcileLocation(
      [official("GBP00307", { rating: 4, comment: text, comparableText: text, createTime: "2026-10-31T00:16:22.971Z" })],
      [stored("f2bc", { rating: 4, reviewText: text, googleAbsoluteDate: "2026-11-26T00:32:55.068Z" })],
    );
    expect(plan.decisions[0]).toMatchObject({ kind: "auto_match", stored: { id: "f2bc" } });
    expect(plan.decisions[0]).toMatchObject({ evidence: expect.arrayContaining(["timestamp_differs_review_edited"]) });
  });

  it("145: the dated copy is matched and the empty undated copy is left for removal", () => {
    const text = "I had a great experience, and had a lot of help from Hailey W. She was great!!";
    const plan = reconcileLocation(
      [official("GBP00145", { comment: text, comparableText: text, createTime: "2026-09-17T16:55:35.515Z" })],
      [stored("6a09", { reviewText: text, googleAbsoluteDate: "2026-10-25T17:34:19.515Z" }), stored("b330", { reviewText: null, googleAbsoluteDate: null })],
    );
    expect(plan.decisions[0]).toMatchObject({ kind: "auto_match", stored: { id: "6a09" } });
  });

  it("Apify's <br> line breaks are the API's newlines", () => {
    const plan = reconcileLocation(
      [official("GBP00001", { comment: "Outstanding!\n\nI can’t say enough", comparableText: "Outstanding!\n\nI can’t say enough" })],
      [stored("a", { reviewText: "Outstanding!<br><br>I can’t say enough", googleAbsoluteDate: "2026-10-01T15:02:12.000Z" })],
    );
    expect(kinds(plan)).toEqual(["auto_match"]);
  });

  it("text edited the same day, same person and stars: matched", () => {
    const plan = reconcileLocation([official("GBP00001", { comment: "Loved it, edited", comparableText: "Loved it, edited" })], [stored("a")]);
    expect(plan.decisions[0]).toMatchObject({ kind: "auto_match", evidence: expect.arrayContaining(["text_edited"]) });
  });

  /*
   * Changed on purpose the same day it was written (QA, 18 Dec 2026): the live
   * backfill showed Apify took EDITED OLD reviews for new ones. With the same
   * name and rating and no other such row on either side it is the same review.
   */
  it("text edited AND weeks apart: the one twin on both sides is matched; two twins go to a person", () => {
    const edited = { comment: "Changed", comparableText: "Changed", createTime: "2026-10-20T15:00:00.000Z" };
    const one = reconcileLocation([official("GBP00001", edited)], [stored("a")]);
    expect(one.decisions[0]).toMatchObject({ kind: "auto_match", evidence: expect.arrayContaining(["only_review_by_this_person"]) });
    const two = reconcileLocation([official("GBP00001", edited)], [stored("a"), stored("b", { reviewText: "Other" })]);
    expect(kinds(two)).toEqual(["needs_review"]);
  });

  it("254: an edited 2025 review Apify held as 24 Nov 2026 is matched to Google's review", () => {
    const plan = reconcileLocation(
      [official("GBP00254", { comment: null, comparableText: null, createTime: "2025-03-28T18:00:00.000Z" })],
      [stored("r254", { reviewText: null, googleAbsoluteDate: "2026-11-24T16:00:00.000Z" })],
    );
    expect(plan.decisions[0]).toMatchObject({ kind: "auto_match", stored: { id: "r254" } });
  });
});
