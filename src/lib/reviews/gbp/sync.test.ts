import { describe, expect, it, vi } from "vitest";

import type { IncomingGoogleReview } from "../types";
import type { GbpClient } from "./client";
import { cronScope, DEFAULT_LIMITS, FULL_READ_UTC_HOUR } from "./config";
import { GbpApiError } from "./http";
import type { StoredReview } from "./reconcile";
import type { GbpStore, LinkInput, MappedLocation, ReviewItemInput } from "./store";
import { planPeriodAssignment } from "../period-assignment";
import { MAX_REMOVED_PER_LOCATION, runGbpSync, type SyncDeps } from "./sync";

const T = "2026-10-01T15:00:00.000Z";
const mapping = (code: string, n: number): MappedLocation => ({
  locationId: `loc-${code}`,
  storeCode: code,
  label: `Sun Tan City ${code}`,
  accountName: "accounts/1",
  gbpLocationName: `locations/${n}`,
  gbpPlaceId: `ChIJplace${code}0000`,
  verifiedPlaceId: `ChIJplace${code}0000`,
});

const apiReview = (id: string, over: Record<string, unknown> = {}, location = "locations/9") => ({
  name: `accounts/1/${location}/reviews/${id}`,
  reviewId: id,
  reviewer: { displayName: "Sarah Miller" },
  starRating: "FIVE",
  comment: "Loved it",
  createTime: T,
  updateTime: T,
  ...over,
});

const stored = (id: string, over: Partial<StoredReview> = {}): StoredReview => ({
  id,
  externalReviewId: `apify-${id}-${"z".repeat(50)}`,
  gbpReviewId: null,
  reviewerName: "Sarah Miller",
  rating: 5,
  reviewText: "Loved it",
  googleAbsoluteDate: T,
  hasOwnerResponse: false,
  ownerResponseText: null,
  ...over,
});

function fixture(opts: {
  mappings?: MappedLocation[];
  reviews?: Record<string, ReturnType<typeof apiReview>[]>;
  storedByLocation?: Record<string, StoredReview[]>;
  failOn?: Record<string, GbpApiError>;
  anchors?: Record<string, string | null>;
  busy?: boolean;
  truncated?: boolean;
}) {
  const writes = { links: [] as LinkInput[], items: [] as ReviewItemInput[], runs: 0, finished: 0 };
  const fetchedLocations: string[] = [];
  const removals: { locationId: string; remove: string[]; restore: string[] }[] = [];
  const closedItems: { gbpReviewId: string; reviewId: string }[] = [];

  const client = {
    requestCount: 0,
    listReviews: vi.fn(async (_a: string, location: string) => {
      fetchedLocations.push(location);
      const failure = opts.failOn?.[location];
      if (failure) throw failure;
      return { reviews: opts.reviews?.[location] ?? [], averageRating: 4.8, totalReviewCount: 10, truncated: opts.truncated ?? false };
    }),
  } as unknown as GbpClient;

  const store: GbpStore = {
    readListings: vi.fn(async () => []),
    readConfirmedMappings: vi.fn(async (codes) => (opts.mappings ?? []).filter((m) => !codes || codes.includes(m.storeCode))),
    readStoredReviews: vi.fn(async (locationId) => opts.storedByLocation?.[locationId] ?? []),
    readAnchor: vi.fn(async (storeCode: string) => opts.anchors?.[storeCode] ?? null),
    lookupIdsByExternalId: vi.fn(async (_l: string, ids: string[]) => new Map<string, string>(ids.map((id) => [id, `row-for-${id}`] as [string, string]))),
    applyLinks: vi.fn(async (links) => {
      writes.links.push(...links);
      return { linked: links.length, refreshed: 0, conflicts: 0 };
    }),
    closeLinkedReviewItems: vi.fn(async (links: { gbpReviewId: string; reviewId: string }[]) => {
      closedItems.push(...links);
      return links.length;
    }),
    applyRemovals: vi.fn(async (locationId: string, input: { remove: string[]; restore: string[] }) => {
      removals.push({ locationId, ...input });
      return { removed: input.remove.length, restored: input.restore.length };
    }),
    recordReviewItems: vi.fn(async (items) => {
      writes.items.push(...items);
      return items.length;
    }),
    confirmMapping: vi.fn(async () => "confirmed"),
    claimRun: vi.fn(async () => {
      if (opts.busy) return null;
      writes.runs += 1;
      return "run-1";
    }),
    getActiveConnection: vi.fn(async () => null),
    saveConnection: vi.fn(async () => "conn-1"),
    endConnection: vi.fn(async () => undefined),
    touchConnection: vi.fn(async () => undefined),
    finishRun: vi.fn(async () => {
      writes.finished += 1;
    }),
    recordRun: vi.fn(async () => undefined),
    clearMapping: vi.fn(async () => "cleared" as const),
    readOverviewRows: vi.fn(async () => ({ listings: [], runs: [], connection: null })),
  };

  const ingested: IncomingGoogleReview[][] = [];
  const ingest = vi.fn(async (...args: [IncomingGoogleReview[], unknown?]) => {
    const [batch] = args;
    ingested.push(batch);
    return { runId: "r", received: batch.length, created: batch.length, updated: 0, duplicates: 0, ignoredNonStc: 0, invalid: 0, countedIntoPeriod: 0, storedAsHistorical: batch.length, storeFindings: [], problems: [] };
  });

  const deps: SyncDeps = { client, store, limits: DEFAULT_LIMITS, ingest: ingest as SyncDeps["ingest"] };
  return { deps, writes, ingested, ingest, fetchedLocations, store, removals, closedItems };
}

const dry = { requestedMode: "dry_run", scope: "incremental", trigger: "admin" } as const;
const live = { requestedMode: "live", scope: "incremental", trigger: "cron" } as const;
const env = (mode: string, extra: Record<string, string> = {}) =>
  ({ GBP_SYNC_MODE: mode, VERCEL_ENV: "production", ...extra }) as unknown as NodeJS.ProcessEnv;
/** Post-cutover: creation switched on, Apify off. */
const full = { GBP_CREATE_NEW_REVIEWS: "true" };

describe("runGbpSync", () => {
  it("is disabled, and touches nothing, when GBP_SYNC_MODE is off", async () => {
    const f = fixture({ mappings: [mapping("306", 9)] });
    const report = await runGbpSync(live, { ...f.deps, env: env("") });
    expect(report.status).toBe("disabled");
    expect(f.fetchedLocations).toEqual([]);
    expect(f.store.readConfirmedMappings).not.toHaveBeenCalled();
  });

  it("a DRY RUN reads and reports but writes nothing at all", async () => {
    const f = fixture({
      mappings: [mapping("306", 9)],
      reviews: { "locations/9": [apiReview("GBP00001"), apiReview("GBP00002", { createTime: "2026-09-01T10:00:00Z", reviewer: { displayName: "New Person" }, comment: "Brand new" })] },
      storedByLocation: { "loc-306": [stored("a")] },
    });
    const report = await runGbpSync(dry, { ...f.deps, env: env("dry_run") });
    expect(report.mode).toBe("dry_run");
    expect(report.totals).toMatchObject({ fetched: 2, autoMatched: 1, newReviews: 1, needsReview: 0 });
    expect(f.ingest).not.toHaveBeenCalled();
    expect(f.writes).toEqual({ links: [], items: [], runs: 0, finished: 0 });
  });

  it("the environment can force a dry run even when live is requested", async () => {
    const f = fixture({ mappings: [mapping("306", 9)], reviews: { "locations/9": [apiReview("GBP00001")] } });
    const report = await runGbpSync(live, { ...f.deps, env: env("dry_run") });
    expect(report.mode).toBe("dry_run");
    expect(f.ingest).not.toHaveBeenCalled();
    expect(f.writes.links).toEqual([]);
  });

  it("only requests CONFIRMED listings from Google — an unmapped or other-brand location is never fetched", async () => {
    const f = fixture({ mappings: [mapping("306", 9)], reviews: { "locations/9": [] } });
    await runGbpSync(dry, { ...f.deps, env: env("dry_run") });
    expect(f.fetchedLocations).toEqual(["locations/9"]);
  });

  it("live: files a known review under its EXISTING id with stored name/text, and a new one under the official id", async () => {
    const f = fixture({
      mappings: [mapping("306", 9)],
      reviews: {
        "locations/9": [
          apiReview("GBP00001", { reviewer: { displayName: "Sarah Miller" }, reviewReply: { comment: "Thank you!" } }),
          apiReview("GBP00002", { createTime: "2026-09-01T10:00:00Z", reviewer: { displayName: "New Person" }, comment: "Brand new", starRating: "FOUR" }),
        ],
      },
      storedByLocation: { "loc-306": [stored("a", { reviewerName: "Sarah Miller", reviewText: "Loved it" })] },
    });
    const report = await runGbpSync(live, { ...f.deps, env: env("live", full) });
    expect(report.status).toBe("succeeded");
    expect(report.filing).toBe("full");

    const [batch] = f.ingested;
    const known = batch.find((r) => r.externalReviewId.startsWith("apify-a"))!;
    expect(known).toMatchObject({ reviewerName: "Sarah Miller", reviewText: "Loved it", hasOwnerResponse: true, ownerResponseText: "Thank you!" });
    const fresh = batch.find((r) => r.externalReviewId === "GBP00002")!;
    expect(fresh).toMatchObject({ reviewerName: "New Person", rating: 4, googleAbsoluteDate: "2026-09-01T10:00:00.000Z" });

    /* Newest first, so the anchor planner sees a trustworthy order. */
    expect(batch.map((r) => r.feedPosition)).toEqual([0, 1]);
    expect(f.writes.links.map((l) => [l.gbpReviewId, l.method, l.reviewId])).toEqual(
      expect.arrayContaining([["GBP00001", "auto_match", "a"], ["GBP00002", "created_from_gbp", "row-for-GBP00002"]]),
    );
  });

  it("live: ingestion is called with the gbp_api source and never carries a reporting-week field", async () => {
    const f = fixture({ mappings: [mapping("306", 9)], reviews: { "locations/9": [apiReview("GBP00001")] } });
    await runGbpSync(live, { ...f.deps, env: env("live", full) });
    expect(f.ingest.mock.calls[0][1]).toMatchObject({ ingestionSource: "gbp_api" });
    expect(JSON.stringify(f.ingested)).not.toMatch(/reporting_?week|firstSeen|anchor/i);
  });

  it("live: an ambiguous review is queued for a person and is NOT ingested", async () => {
    const f = fixture({
      mappings: [mapping("306", 9)],
      reviews: { "locations/9": [apiReview("GBP00001")] },
      /* Two undated copies (QA, 18 Dec 2026: ONE undated twin is now matched on purpose, see reconcile.test.ts). */
      storedByLocation: { "loc-306": [stored("a", { googleAbsoluteDate: null }), stored("b", { googleAbsoluteDate: null })] },
    });
    const report = await runGbpSync(live, { ...f.deps, env: env("live") });
    expect(report.totals.needsReview).toBe(1);
    expect(f.ingest).not.toHaveBeenCalled();
    expect(f.writes.items).toEqual([
      expect.objectContaining({ gbpReviewId: "GBP00001", candidateReviewIds: ["a", "b"], reasons: expect.arrayContaining(["no_timestamp_on_existing", "multiple_candidates"]) }),
    ]);
    expect(f.writes.links).toEqual([]);
  });

  it("is idempotent: a second run over already-linked reviews files nothing new and creates no duplicates", async () => {
    const f = fixture({
      mappings: [mapping("306", 9)],
      reviews: { "locations/9": [apiReview("GBP00001")] },
      storedByLocation: { "loc-306": [stored("a", { gbpReviewId: "GBP00001" })] },
    });
    const report = await runGbpSync(live, { ...f.deps, env: env("live") });
    expect(report.totals).toMatchObject({ alreadyLinked: 1, newReviews: 0, autoMatched: 0 });
    expect(f.ingested[0].map((r) => r.externalReviewId)).toEqual([stored("a").externalReviewId]);
    expect(f.writes.links[0].method).toBe("exact_id");
  });

  it("a live historical backfill is refused unless explicitly allowed", async () => {
    const f = fixture({ mappings: [mapping("306", 9)] });
    const refused = await runGbpSync({ ...live, scope: "backfill" }, { ...f.deps, env: env("live") });
    expect(refused.status).toBe("refused");
    expect(f.fetchedLocations).toEqual([]);
    const allowed = await runGbpSync({ ...live, scope: "backfill" }, { ...f.deps, env: env("live", { GBP_ALLOW_LIVE_BACKFILL: "true" }) });
    expect(allowed.status).toBe("succeeded");
  });

  it("a dry-run backfill is always allowed", async () => {
    const f = fixture({ mappings: [mapping("306", 9)] });
    const report = await runGbpSync({ ...dry, scope: "backfill" }, { ...f.deps, env: env("dry_run") });
    expect(report.status).toBe("succeeded");
  });

  it("one failing listing does not stop the others", async () => {
    const f = fixture({
      mappings: [mapping("306", 9), mapping("307", 10)],
      reviews: { "locations/10": [] },
      failOn: { "locations/9": new GbpApiError("not_found", "x") },
    });
    const report = await runGbpSync(dry, { ...f.deps, env: env("dry_run") });
    expect(report.status).toBe("partial");
    expect(report.locations.map((l) => [l.storeCode, l.status, l.errorCode ?? null])).toEqual([["306", "failed", "not_found"], ["307", "ok", null]]);
  });

  it("revoked authorisation stops the whole run instead of failing each listing in turn", async () => {
    const f = fixture({
      mappings: [mapping("306", 9), mapping("307", 10)],
      failOn: { "locations/9": new GbpApiError("auth_revoked", "x") },
    });
    const report = await runGbpSync(live, { ...f.deps, env: env("live") });
    expect(report.status).toBe("failed");
    expect(report.locations[1]).toMatchObject({ status: "skipped", errorCode: "auth_revoked" });
    expect(f.fetchedLocations).toEqual(["locations/9"]);
    expect(f.store.finishRun).toHaveBeenCalledWith("run-1", expect.objectContaining({ status: "failed", errorCode: "auth_revoked" }));
  });

  it("scopes a Pub/Sub-triggered run to the named listing only", async () => {
    const f = fixture({ mappings: [mapping("306", 9), mapping("307", 10)], reviews: { "locations/9": [], "locations/10": [] } });
    await runGbpSync({ ...live, trigger: "pubsub", storeCodes: ["307"] }, { ...f.deps, env: env("dry_run") });
    expect(f.fetchedLocations).toEqual(["locations/10"]);
  });

  it("compares Google's total and average with what is stored, and flags a truncated read", async () => {
    const f = fixture({ mappings: [mapping("306", 9)], reviews: { "locations/9": [apiReview("GBP00001")] }, storedByLocation: { "loc-306": [stored("a"), stored("b", { rating: 3 })] } });
    const report = await runGbpSync(dry, { ...f.deps, env: env("dry_run") });
    expect(report.locations[0]).toMatchObject({ storedTotal: 2, storedAverage: 4, googleTotal: 10, googleAverage: 4.8 });
  });

  it("never writes review text or names into the run ledger summary", async () => {
    const f = fixture({ mappings: [mapping("306", 9)], reviews: { "locations/9": [apiReview("GBP00001")] } });
    await runGbpSync(live, { ...f.deps, env: env("live") });
    const summary = JSON.stringify((f.store.finishRun as ReturnType<typeof vi.fn>).mock.calls[0][1].summary);
    expect(summary).not.toMatch(/Sarah|Loved it/);
  });

  describe("while Apify is live (the default): enrich-only", () => {
    const overlapFixture = () =>
      fixture({
        mappings: [mapping("306", 9)],
        reviews: {
          "locations/9": [
            apiReview("GBP00001", { reviewReply: { comment: "Thank you!" } }),
            apiReview("GBP00002", { createTime: "2026-10-09T10:00:00Z", reviewer: { displayName: "Brand New" }, comment: "Fresh" }),
          ],
        },
        storedByLocation: { "loc-306": [stored("a")] },
      });

    it("never creates a review: a brand-new official review is reported as deferred, not filed", async () => {
      const f = overlapFixture();
      const report = await runGbpSync(live, { ...f.deps, env: env("live") });
      expect(report.filing).toBe("enrich_only");
      expect(report.totals.newReviews).toBe(1);
      expect(report.locations[0].deferredNewReviews).toBe(1);
      const filed = f.ingested.flat().map((r) => r.externalReviewId);
      expect(filed).toEqual([stored("a").externalReviewId]);
      expect(filed).not.toContain("GBP00002");
      expect(f.writes.links.map((l) => l.gbpReviewId)).toEqual(["GBP00001"]);
    });

    it("files known reviews with NO feed position, so the real period planner can assign nothing and move no anchor", async () => {
      const f = overlapFixture();
      await runGbpSync(live, { ...f.deps, env: env("live") });
      const batch = f.ingested[0];
      expect(batch.every((r) => r.feedPosition === null)).toBe(true);

      // Feed the exact batch to the REAL planner with an anchor set on a stored review.
      const anchorId = stored("a").externalReviewId;
      const plan = planPeriodAssignment(
        batch.map((r) => ({
          externalReviewId: r.externalReviewId,
          storeCode: r.storeCode,
          feedPosition: r.feedPosition ?? null,
          relativeDateText: null,
          publishedAt: r.googleAbsoluteDate ?? null,
        })),
        new Map([["306", anchorId]]),
      );
      expect([...plan.assignments.values()].every((v) => v === "historical")).toBe(true);
      expect(plan.storePlans[0]).toMatchObject({ advanceAnchorTo: null, counted: 0, finding: "feed_position_missing" });
    });

    it("still takes a missing owner reply from Google for a stored review", async () => {
      const f = overlapFixture();
      await runGbpSync(live, { ...f.deps, env: env("live") });
      expect(f.ingested[0][0]).toMatchObject({ hasOwnerResponse: true, ownerResponseText: "Thank you!" });
    });

    it("creation stays refused when the switch is on but Apify is still enabled", async () => {
      const f = overlapFixture();
      const report = await runGbpSync(live, { ...f.deps, env: env("live", { ...full, APIFY_SYNC_ENABLED: "true" }) });
      expect(report.filing).toBe("enrich_only");
      expect(f.ingested.flat().map((r) => r.externalReviewId)).not.toContain("GBP00002");
    });

    it("creation stays refused when Apify is off but the switch is not set", async () => {
      const f = overlapFixture();
      const report = await runGbpSync(live, { ...f.deps, env: env("live") });
      expect(report.filing).toBe("enrich_only");
    });
  });

  describe("preview deployments (shared production database)", () => {
    it("are forced to a read-only dry run even if live is requested and configured", async () => {
      const f = fixture({ mappings: [mapping("306", 9)], reviews: { "locations/9": [apiReview("GBP00001")] }, storedByLocation: { "loc-306": [stored("a")] } });
      for (const vercelEnv of ["preview", "development", ""]) {
        const report = await runGbpSync(live, { ...f.deps, env: env("live", { ...full, VERCEL_ENV: vercelEnv }) });
        expect(report.mode).toBe("dry_run");
        expect(report.forcedDryRunReason).toMatch(/not a production deployment/i);
      }
      expect(f.ingest).not.toHaveBeenCalled();
      expect(f.writes).toEqual({ links: [], items: [], runs: 0, finished: 0 });
    });
  });

  describe("dry-run projection of full filing (cutover evidence)", () => {
    it("shows how many reviews would start counting, using the real planner and the real anchor, and writes nothing", async () => {
      const anchorRow = stored("anchor", { externalReviewId: "apify-anchor-" + "q".repeat(50), googleAbsoluteDate: "2026-09-01T00:00:00.000Z", reviewerName: "Old Timer", reviewText: "Old" });
      const f = fixture({
        mappings: [mapping("306", 9)],
        reviews: {
          "locations/9": [
            apiReview("GBP00002", { createTime: "2026-10-09T10:00:00Z", reviewer: { displayName: "Brand New" }, comment: "Fresh" }),
            apiReview("GBP00009", { createTime: "2026-09-01T00:00:00Z", reviewer: { displayName: "Old Timer" }, comment: "Old" }),
          ],
        },
        storedByLocation: { "loc-306": [anchorRow] },
        anchors: { "306": anchorRow.externalReviewId },
      });
      const report = await runGbpSync(dry, { ...f.deps, env: env("dry_run") });
      expect(report.locations[0].projectedIfFull).toEqual({ counted: 1, historical: 1, finding: null });
      expect(f.ingest).not.toHaveBeenCalled();
      expect(f.writes).toEqual({ links: [], items: [], runs: 0, finished: 0 });
    });

    it("reports the planner's finding when there is no anchor, so nothing would count", async () => {
      const f = fixture({ mappings: [mapping("306", 9)], reviews: { "locations/9": [apiReview("GBP00001")] } });
      const report = await runGbpSync(dry, { ...f.deps, env: env("dry_run") });
      expect(report.locations[0].projectedIfFull).toMatchObject({ counted: 0, finding: "no_anchor" });
    });
  });

  describe("run lock, completeness and dead grants", () => {
    it("a live run that cannot take the lock reports busy and reads nothing", async () => {
      const f = fixture({ mappings: [mapping("306", 9)], reviews: { "locations/9": [apiReview("GBP00001")] }, busy: true });
      const report = await runGbpSync(live, { ...f.deps, env: env("live") });
      expect(report.status).toBe("busy");
      expect(f.fetchedLocations).toEqual([]);
      expect(f.ingest).not.toHaveBeenCalled();
    });

    it("a dry run takes no lock", async () => {
      const f = fixture({ mappings: [mapping("306", 9)], reviews: { "locations/9": [] }, busy: true });
      const report = await runGbpSync(dry, { ...f.deps, env: env("dry_run") });
      expect(report.status).toBe("succeeded");
      expect(f.store.claimRun).not.toHaveBeenCalled();
    });

    it("records that the connection was used on a live run", async () => {
      const f = fixture({ mappings: [mapping("306", 9)], reviews: { "locations/9": [] } });
      await runGbpSync(live, { ...f.deps, connectionId: "conn-9", env: env("live") });
      expect(f.store.touchConnection).toHaveBeenCalledWith("conn-9");
    });

    it("a revoked grant ends the stored connection (live only), so the screen says reconnect", async () => {
      const f = fixture({ mappings: [mapping("306", 9)], failOn: { "locations/9": new GbpApiError("auth_revoked", "x") } });
      await runGbpSync(live, { ...f.deps, env: env("live") });
      expect(f.store.endConnection).toHaveBeenCalledWith("expired", "invalid_grant", expect.stringContaining("system"));
      const g = fixture({ mappings: [mapping("306", 9)], failOn: { "locations/9": new GbpApiError("auth_revoked", "x") } });
      await runGbpSync(dry, { ...g.deps, env: env("dry_run") });
      expect(g.store.endConnection).not.toHaveBeenCalled();
    });

    it("a zero-quota project (not yet approved) stops the whole run instead of failing each listing", async () => {
      const f = fixture({ mappings: [mapping("306", 9), mapping("307", 10)], failOn: { "locations/9": new GbpApiError("api_access_pending", "x") } });
      const report = await runGbpSync(dry, { ...f.deps, env: env("dry_run") });
      expect(report.locations[1]).toMatchObject({ status: "skipped", errorCode: "api_access_pending" });
      expect(f.fetchedLocations).toEqual(["locations/9"]);
    });

    it("a review that belongs to ANOTHER listing is refused and makes the read incomplete", async () => {
      const f = fixture({
        mappings: [mapping("306", 9)],
        reviews: { "locations/9": [apiReview("GBP00001"), apiReview("GBP00002", {}, "locations/777")] },
        storedByLocation: { "loc-306": [stored("a")] },
      });
      const report = await runGbpSync(dry, { ...f.deps, env: env("dry_run") });
      expect(report.locations[0]).toMatchObject({ fetched: 1, resourceMismatch: 1, complete: false, unmatchedStored: 0 });
    });

    it("is complete only when everything was read and Google's total is not larger", async () => {
      const f = fixture({ mappings: [mapping("306", 9)], reviews: { "locations/9": [apiReview("GBP00001")] } });
      // the fixture reports totalReviewCount 10, so one review read is NOT complete
      const report = await runGbpSync(dry, { ...f.deps, env: env("dry_run") });
      expect(report.locations[0].complete).toBe(false);
    });
  });

  describe("backfill window report (September–October 2026)", () => {
    const sept = { createTime: "2026-09-10T10:00:00Z" };
    const oct = { createTime: "2026-10-05T10:00:00Z" };
    const aug = { createTime: "2026-08-20T10:00:00Z" };

    it("sizes what Google holds in the window against what Ask Sunny holds, by month, and writes nothing", async () => {
      const f = fixture({
        mappings: [mapping("306", 9)],
        reviews: {
          "locations/9": [
            apiReview("GBP00001", sept),                                                        // held (auto-matched)
            apiReview("GBP00002", { ...oct, reviewer: { displayName: "Gap One" }, comment: "Missing one" }),
            apiReview("GBP00003", { createTime: "2026-09-12T09:00:00Z", reviewer: { displayName: "Gap Two" }, comment: "Missing two" }),
            apiReview("GBP00004", { ...aug, reviewer: { displayName: "Old One" }, comment: "Outside window" }),
          ],
        },
        storedByLocation: { "loc-306": [stored("a", { googleAbsoluteDate: "2026-09-10T10:00:00.000Z" })] },
      });
      const report = await runGbpSync({ ...dry, scope: "backfill", window: { from: "2026-09-01", to: "2026-11-01" } }, { ...f.deps, env: env("dry_run") });
      expect(report.window).toMatchObject({ from: "2026-09-01", to: "2026-11-01", google: 3, alreadyHeld: 1, missing: 2, needsReview: 0 });
      expect(report.locations[0].googleByMonth).toEqual({ "2026-08": 1, "2026-09": 2, "2026-10": 1 });
      expect(report.locations[0].missingByMonth).toEqual({ "2026-08": 1, "2026-09": 1, "2026-10": 1 });
      expect(f.ingest).not.toHaveBeenCalled();
      expect(f.writes).toEqual({ links: [], items: [], runs: 0, finished: 0 });
    });

    it("omits the window summary when none is requested", async () => {
      const f = fixture({ mappings: [mapping("306", 9)], reviews: { "locations/9": [apiReview("GBP00001")] } });
      const report = await runGbpSync(dry, { ...f.deps, env: env("dry_run") });
      expect(report.window).toBeUndefined();
    });
  });
});

/*
 * "i dont want any discrepancies" (Paulyne, 17 Dec 2026): the app held reviews
 * Google no longer shows (Sept 116 vs 104, Oct 166 vs 155, Nov 105 vs 99), and
 * the Google sync never marked them, so they kept counting. A full read now
 * marks them `removed_from_google_at`, which every count leaves out.
 */
describe("reviews Google no longer shows", () => {
  const gone = (id: string) => stored(id, { reviewerName: `Gone ${id}`, reviewText: `Removed ${id}` });

  it("live, full list read: a stored review nothing on Google accounts for is marked removed", async () => {
    const f = fixture({
      mappings: [mapping("306", 9)],
      reviews: { "locations/9": [apiReview("GBP00001")] },
      storedByLocation: { "loc-306": [stored("a"), gone("b")] },
    });
    const report = await runGbpSync(live, { ...f.deps, env: env("live", full) });
    expect(f.removals).toEqual([{ locationId: "loc-306", remove: ["b"], restore: [] }]);
    expect(report.locations[0].removedFromGoogle).toMatchObject({ toRemove: 1, removed: 1, refused: null });
  });

  it("a linked review whose Google id is no longer listed is marked removed too", async () => {
    const f = fixture({
      mappings: [mapping("306", 9)],
      reviews: { "locations/9": [apiReview("GBP00001")] },
      storedByLocation: { "loc-306": [stored("a", { gbpReviewId: "GBP00001" }), stored("c", { gbpReviewId: "GBP00099", reviewerName: "Other" })] },
    });
    await runGbpSync(live, { ...f.deps, env: env("live", full) });
    expect(f.removals[0].remove).toEqual(["c"]);
  });

  it("a review Google shows again is restored", async () => {
    const f = fixture({
      mappings: [mapping("306", 9)],
      reviews: { "locations/9": [apiReview("GBP00001")] },
      storedByLocation: { "loc-306": [stored("a", { removed: true })] },
    });
    const report = await runGbpSync(live, { ...f.deps, env: env("live", full) });
    expect(f.removals).toEqual([{ locationId: "loc-306", remove: [], restore: ["a"] }]);
    expect(report.locations[0].removedFromGoogle).toMatchObject({ toRestore: 1, restored: 1 });
  });

  it("a candidate waiting in needs review is never marked removed", async () => {
    const f = fixture({
      mappings: [mapping("306", 9)],
      /* Same person, same day, different rating: a person has to decide. */
      reviews: { "locations/9": [apiReview("GBP00001", { starRating: "TWO", comment: "Not great" })] },
      storedByLocation: { "loc-306": [stored("a")] },
    });
    const report = await runGbpSync(live, { ...f.deps, env: env("live", full) });
    expect(report.totals.needsReview).toBe(1);
    expect(f.removals.flatMap((r) => r.remove)).toEqual([]);
  });

  it("nothing is marked when the read stopped early (only the newest pages)", async () => {
    const f = fixture({
      mappings: [mapping("306", 9)],
      reviews: { "locations/9": [apiReview("GBP00001")] },
      storedByLocation: { "loc-306": [stored("a"), gone("b")] },
      truncated: true,
    });
    await runGbpSync(live, { ...f.deps, env: env("live", full) });
    expect(f.removals).toEqual([]);
  });

  it("a dry run reports what it would mark and writes nothing", async () => {
    const f = fixture({
      mappings: [mapping("306", 9)],
      reviews: { "locations/9": [apiReview("GBP00001")] },
      storedByLocation: { "loc-306": [stored("a"), gone("b")] },
    });
    const report = await runGbpSync(dry, { ...f.deps, env: env("dry_run") });
    expect(report.locations[0].removedFromGoogle).toMatchObject({ toRemove: 1, removed: 0 });
    expect(f.store.applyRemovals).not.toHaveBeenCalled();
  });

  it(`more than ${MAX_REMOVED_PER_LOCATION} missing at one salon is a bad read: nothing is marked`, async () => {
    const many = Array.from({ length: MAX_REMOVED_PER_LOCATION + 1 }, (_, i) => gone(`g${String(i).padStart(3, "0")}`));
    const f = fixture({
      mappings: [mapping("306", 9)],
      reviews: { "locations/9": [apiReview("GBP00001")] },
      storedByLocation: { "loc-306": [stored("a"), ...many] },
    });
    const report = await runGbpSync(live, { ...f.deps, env: env("live", full) });
    expect(f.removals).toEqual([{ locationId: "loc-306", remove: [], restore: [] }]);
    expect(report.locations[0].removedFromGoogle?.refused).toMatch(/none were marked removed/);
  });
});

describe("cronScope", () => {
  const at = (hour: number) => new Date(Date.UTC(2026, 11, 17, hour, 45));
  it("reads every page once a day, in FULL_READ_UTC_HOUR, when live backfill is allowed", () => {
    expect(cronScope(at(FULL_READ_UTC_HOUR), { GBP_ALLOW_LIVE_BACKFILL: "true" } as unknown as NodeJS.ProcessEnv)).toBe("backfill");
    expect(cronScope(at(FULL_READ_UTC_HOUR + 1), { GBP_ALLOW_LIVE_BACKFILL: "true" } as unknown as NodeJS.ProcessEnv)).toBe("incremental");
  });
  it("stays incremental without GBP_ALLOW_LIVE_BACKFILL", () => {
    expect(cronScope(at(FULL_READ_UTC_HOUR), {} as NodeJS.ProcessEnv)).toBe("incremental");
  });
});

describe("a matched review takes Google's posting date (QA, 17 Dec 2026)", () => {
  it("307: held as 26 Nov (the edit), filed as 31 Oct, so it counts in October", async () => {
    const text = "Amazing customer service. I’m taking that back.";
    const f = fixture({
      mappings: [mapping("307", 9)],
      reviews: { "locations/9": [apiReview("GBP00307", { starRating: "FOUR", comment: text, createTime: "2026-10-31T00:16:22.971Z", updateTime: "2026-11-26T00:32:55.068Z" })] },
      storedByLocation: { "loc-307": [stored("f2bc", { rating: 4, reviewText: text, googleAbsoluteDate: "2026-11-26T00:32:55.068Z" })] },
    });
    await runGbpSync(live, { ...f.deps, env: env("live", full) });
    expect(f.ingested.flat()[0]).toMatchObject({ googleAbsoluteDate: "2026-10-31T00:16:22.971Z" });
  });
});

describe("needs-review items close when a later run links them (QA, 18 Dec 2026)", () => {
  /* Pau: "Reviews needing a person: 102 → 107", though most of those had been linked by the backfill. */
  it("a linked Google review closes its open item", async () => {
    const f = fixture({
      mappings: [mapping("307", 9)],
      reviews: { "locations/9": [apiReview("GBP00307")] },
      storedByLocation: { "loc-307": [stored("f2bc")] },
    });
    const report = await runGbpSync(live, { ...f.deps, env: env("live", full) });
    expect(f.closedItems).toEqual([{ gbpReviewId: "GBP00307", reviewId: "f2bc" }]);
    expect(report.locations[0].closedReviewItems).toBe(1);
  });
});

describe("a far-off candidate does not keep a review counting (QA, 18 Dec 2026)", () => {
  it("144: held 20 Oct, only 'candidate' is another name's May 2025 review: marked removed", async () => {
    const f = fixture({
      mappings: [mapping("144", 9)],
      reviews: { "locations/9": [apiReview("GBP00144", { reviewer: { displayName: "Sarah M" }, comment: "Never anywhere else", createTime: "2025-05-20T15:00:00Z", updateTime: "2025-05-20T15:00:00Z" })] },
      storedByLocation: { "loc-144": [stored("r144", { reviewerName: "Sarah Miller", reviewText: "Cleanest location", googleAbsoluteDate: "2026-10-20T15:00:00Z" })] },
    });
    const report = await runGbpSync(live, { ...f.deps, env: env("live", full) });
    expect(report.totals.needsReview).toBe(1);
    expect(f.removals[0].remove).toEqual(["r144"]);
  });

  it("a candidate of the same name, or within two days, still keeps its row", async () => {
    const f = fixture({
      mappings: [mapping("306", 9)],
      reviews: { "locations/9": [apiReview("GBP00001", { starRating: "TWO", comment: "Not great" })] },
      storedByLocation: { "loc-306": [stored("a")] },
    });
    await runGbpSync(live, { ...f.deps, env: env("live", full) });
    expect(f.removals.flatMap((r) => r.remove)).toEqual([]);
  });
});
