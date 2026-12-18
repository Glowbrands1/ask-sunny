import { describe, expect, it, vi } from "vitest";

import type { IncomingGoogleReview } from "../types";
import type { GbpClient } from "./client";
import { DEFAULT_LIMITS } from "./config";
import type { StoredReview } from "./reconcile";
import type { GbpStore, MappedLocation } from "./store";
import { runGbpSync, type SyncDeps } from "./sync";

/**
 * SALON REPORT, 17 Dec 2026 (KS Lawrence, forwarded by the Regional Director):
 *
 *   "Overland Park: Google is showing 5 reviews received within the last 2 weeks, but Ask Sunny is reporting 0."
 *   "Lawrence: Ask Sunny is reporting 5 Google reviews. However, I'm seeing 5 reviews left within the last 5 days,
 *    plus 6 additional reviews within the last 2 weeks."
 *
 * Production that morning: Apify (a logged-out Google Maps scrape) had re-read both listings at 12:03 UTC. Its newest
 * Overland Park review was 1 Dec, at the top of the feed it was given; it held 4 Lawrence reviews since 3 Dec. Google
 * simply did not show the rest to a logged-out reader, so no fix to our counting could find them. The fix is the
 * source: the Business Profile API, signed in as the salons' Google account, which lists every review the owner sees.
 *
 * These tests pin down that the signed-in source finds what Apify missed, with the real reconciler and period planner:
 * a dry run says how many would start counting (the evidence to check before switching), and a live run after the
 * cutover (Apify off, GBP_CREATE_NEW_REVIEWS on) files them. Reviewers are placeholders, not people.
 */

const OVERLAND_PARK = "373";
const LAWRENCE = "314";

const mapping = (code: string, n: number): MappedLocation => ({
  locationId: `loc-${code}`,
  storeCode: code,
  label: `Salon ${code}`,
  accountName: "accounts/1",
  gbpLocationName: `locations/${n}`,
  gbpPlaceId: `ChIJplace${code}0000`,
  verifiedPlaceId: `ChIJplace${code}0000`,
});

const apiReview = (location: number, id: string, createTime: string, name: string) => ({
  name: `accounts/1/locations/${location}/reviews/${id}`,
  reviewId: id,
  reviewer: { displayName: name },
  starRating: "FIVE",
  comment: `Great visit (${name})`,
  createTime,
  updateTime: createTime,
});

/** A review Apify already filed: same reviewer, text and date as Google's, under Apify's own id. */
const apifyRow = (id: string, at: string, name: string): StoredReview => ({
  id,
  externalReviewId: `apify-${id}-${"z".repeat(50)}`,
  gbpReviewId: null,
  reviewerName: name,
  rating: 5,
  reviewText: `Great visit (${name})`,
  googleAbsoluteDate: at,
  hasOwnerResponse: false,
  ownerResponseText: null,
});

/** Overland Park: Apify's newest is 1 Dec (the counted-through anchor); Google also has five from the last 2 weeks. */
const OP_ANCHOR = apifyRow("op-dec01", "2026-12-01T18:00:00.000Z", "Reviewer 01");
const OP_GOOGLE = [
  apiReview(373, "REVOP05", "2026-12-15T17:00:00Z", "Reviewer 02"),
  apiReview(373, "REVOP04", "2026-12-12T16:00:00Z", "Reviewer 03"),
  apiReview(373, "REVOP03", "2026-12-09T15:00:00Z", "Reviewer 04"),
  apiReview(373, "REVOP02", "2026-12-06T21:00:00Z", "Reviewer 05"),
  apiReview(373, "REVOP01", "2026-12-04T19:00:00Z", "Reviewer 06"),
  apiReview(373, "REVOPA0", OP_ANCHOR.googleAbsoluteDate!, "Reviewer 01"),
];

/** Lawrence: 5 in the last 5 days and 6 more in the 2 weeks; Apify held 4 of those 11 (16, 12, 11, 11 Dec). */
const LAW_ANCHOR = apifyRow("law-dec01", "2026-12-01T19:32:00.000Z", "Reviewer 07");
const LAW_HELD = [
  apifyRow("law-dec16", "2026-12-16T17:43:00.000Z", "Reviewer 08"),
  apifyRow("law-dec12", "2026-12-12T17:10:00.000Z", "Reviewer 09"),
  apifyRow("law-dec11a", "2026-12-11T19:30:00.000Z", "Reviewer 10"),
  apifyRow("law-dec11b", "2026-12-11T19:13:00.000Z", "Reviewer 11"),
];
const LAW_GOOGLE = [
  apiReview(314, "REVL11", "2026-12-17T14:00:00Z", "Reviewer 12"),
  apiReview(314, "REVL10", "2026-12-16T17:43:00Z", "Reviewer 08"),
  apiReview(314, "REVL09", "2026-12-15T20:00:00Z", "Reviewer 13"),
  apiReview(314, "REVL08", "2026-12-14T18:00:00Z", "Reviewer 14"),
  apiReview(314, "REVL07", "2026-12-13T16:00:00Z", "Reviewer 15"),
  apiReview(314, "REVL06", "2026-12-12T17:10:00Z", "Reviewer 09"),
  apiReview(314, "REVL05", "2026-12-11T19:30:00Z", "Reviewer 10"),
  apiReview(314, "REVL04", "2026-12-11T19:13:00Z", "Reviewer 11"),
  apiReview(314, "REVL03", "2026-12-08T15:00:00Z", "Reviewer 16"),
  apiReview(314, "REVL02", "2026-12-06T22:00:00Z", "Reviewer 17"),
  apiReview(314, "REVL01", "2026-12-04T13:00:00Z", "Reviewer 18"),
  apiReview(314, "REVLA0", LAW_ANCHOR.googleAbsoluteDate!, "Reviewer 07"),
];

function fixture() {
  const reviews: Record<string, ReturnType<typeof apiReview>[]> = { "locations/373": OP_GOOGLE, "locations/314": LAW_GOOGLE };
  const stored: Record<string, StoredReview[]> = { [`loc-${OVERLAND_PARK}`]: [OP_ANCHOR], [`loc-${LAWRENCE}`]: [LAW_ANCHOR, ...LAW_HELD] };
  const anchors: Record<string, string> = { [OVERLAND_PARK]: OP_ANCHOR.externalReviewId, [LAWRENCE]: LAW_ANCHOR.externalReviewId };
  const mappings = [mapping(OVERLAND_PARK, 373), mapping(LAWRENCE, 314)];

  const client = {
    requestCount: 0,
    listReviews: vi.fn(async (_a: string, location: string) => ({
      reviews: reviews[location] ?? [],
      averageRating: 4.9,
      totalReviewCount: (reviews[location] ?? []).length,
      truncated: false,
    })),
  } as unknown as GbpClient;

  const store = {
    readConfirmedMappings: vi.fn(async (codes?: string[]) => mappings.filter((m) => !codes || codes.includes(m.storeCode))),
    readStoredReviews: vi.fn(async (locationId: string) => stored[locationId] ?? []),
    readAnchor: vi.fn(async (code: string) => anchors[code] ?? null),
    lookupIdsByExternalId: vi.fn(async (_l: string, ids: string[]) => new Map(ids.map((id) => [id, `row-${id}`] as [string, string]))),
    applyLinks: vi.fn(async (links: unknown[]) => ({ linked: links.length, refreshed: 0, conflicts: 0 })),
    recordReviewItems: vi.fn(async (items: unknown[]) => items.length),
    closeLinkedReviewItems: vi.fn(async (links: unknown[]) => links.length),
    applyRemovals: vi.fn(async (_l: string, input: { remove: string[]; restore: string[] }) => ({ removed: input.remove.length, restored: input.restore.length })),
    claimRun: vi.fn(async () => "run-1"),
    finishRun: vi.fn(async () => undefined),
    recordRun: vi.fn(async () => undefined),
    touchConnection: vi.fn(async () => undefined),
    endConnection: vi.fn(async () => undefined),
  } as unknown as GbpStore;

  const ingested: IncomingGoogleReview[][] = [];
  const ingest = vi.fn(async (batch: IncomingGoogleReview[]) => {
    ingested.push(batch);
    return { runId: "r", received: batch.length, created: batch.length, updated: 0, duplicates: 0, ignoredNonStc: 0, invalid: 0, countedIntoPeriod: 0, storedAsHistorical: 0, storeFindings: [], problems: [] };
  });

  const deps: SyncDeps = { client, store, limits: DEFAULT_LIMITS, ingest: ingest as unknown as SyncDeps["ingest"] };
  return { deps, ingested, ingest };
}

const env = (mode: string, extra: Record<string, string> = {}) =>
  ({ GBP_SYNC_MODE: mode, VERCEL_ENV: "production", ...extra }) as unknown as NodeJS.ProcessEnv;
const dryRun = { requestedMode: "dry_run", scope: "incremental", trigger: "admin" } as const;
const liveRun = { requestedMode: "live", scope: "incremental", trigger: "cron" } as const;
const byStore = (report: Awaited<ReturnType<typeof runGbpSync>>, code: string) => report.locations.find((l) => l.storeCode === code)!;

describe("salon report 17 Dec 2026: Google shows reviews Ask Sunny never received", () => {
  it('"Overland Park: Google is showing 5 reviews received within the last 2 weeks, but Ask Sunny is reporting 0." — the signed-in source would count all 5', async () => {
    const f = fixture();
    const report = await runGbpSync(dryRun, { ...f.deps, env: env("dry_run") });
    expect(byStore(report, OVERLAND_PARK).projectedIfFull).toMatchObject({ counted: 5, finding: null });
    expect(f.ingest).not.toHaveBeenCalled();
  });

  it('"Lawrence: … 5 reviews left within the last 5 days, plus 6 additional reviews within the last 2 weeks." — all 11 count, the 4 Apify held are not doubled', async () => {
    const f = fixture();
    const report = await runGbpSync(dryRun, { ...f.deps, env: env("dry_run") });
    expect(byStore(report, LAWRENCE).projectedIfFull).toMatchObject({ counted: 11, finding: null });
    expect(byStore(report, LAWRENCE).alreadyLinked + byStore(report, LAWRENCE).autoMatched).toBe(5);
  });

  it("after the cutover (Apify off, GBP_CREATE_NEW_REVIEWS on) a live run files the 5 + 7 reviews Apify never saw", async () => {
    const f = fixture();
    const report = await runGbpSync(liveRun, { ...f.deps, env: env("live", { GBP_CREATE_NEW_REVIEWS: "true" }) });
    expect(report.filing).toBe("full");
    const filedNew = f.ingested.flat().filter((r) => !r.externalReviewId.startsWith("apify-")).map((r) => r.externalReviewId);
    expect(filedNew.filter((id) => id.startsWith("REVOP")).sort()).toEqual(["REVOP01", "REVOP02", "REVOP03", "REVOP04", "REVOP05"]);
    expect(filedNew.filter((id) => id.startsWith("REVL")).sort()).toEqual(["REVL01", "REVL02", "REVL03", "REVL07", "REVL08", "REVL09", "REVL11"]);
  });

  it("while Apify is still on, the signed-in source only enriches — which is why switching Apify off is part of the fix", async () => {
    const f = fixture();
    const report = await runGbpSync(liveRun, {
      ...f.deps,
      env: env("live", { GBP_CREATE_NEW_REVIEWS: "true", APIFY_SYNC_ENABLED: "true" }),
    });
    expect(report.filing).toBe("enrich_only");
  });
});
