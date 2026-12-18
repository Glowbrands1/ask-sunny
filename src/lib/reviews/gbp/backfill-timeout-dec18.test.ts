import { describe, expect, it, vi } from "vitest";

/*
 * Pau, 18 Dec 2026: "The 9:21 AM PHT backfill hit a Vercel 504 timeout after
 * about 5 minutes and left the History entry stuck in running". Closing the
 * needs-review items made one request per linked review (about 4,900 on a full
 * read), and nothing stopped the run before Vercel's 300 seconds.
 */
const requests: { op: string; ids?: string[] }[] = [];
const open = new Set(["GBP-0007", "GBP-0420"]);
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => ({
    from: () => {
      let op = "select";
      let byId: string | null = null;
      const query = {
        select: () => {
          if (op !== "update") return query;
          requests.push({ op: "update", ids: [byId as string] });
          return Promise.resolve({ data: [{ id: byId }], error: null });
        },
        update: () => {
          op = "update";
          return query;
        },
        eq: (column: string, value: string) => {
          if (column === "id") byId = value;
          return query;
        },
        in: (_column: string, ids: string[]) => {
          requests.push({ op: "select", ids });
          if (ids.length > 100) return Promise.resolve({ data: null, error: { code: "URI_TOO_LONG" } });
          return Promise.resolve({
            data: ids.filter((id) => open.has(id)).map((id) => ({ id: `item-${id}`, gbp_review_id: id })),
            error: null,
          });
        },
      };
      return query;
    },
  }),
}));

import { DEFAULT_LIMITS } from "./config";
import { createSupabaseStore } from "./store";
import { RUN_TIME_BUDGET_MS, runGbpSync, type SyncDeps } from "./sync";
import type { GbpStore, MappedLocation } from "./store";
import type { GbpClient } from "./client";

describe("closeLinkedReviewItems", () => {
  it("a full read's 4,900 links cost 49 reads and one write per open item, not 4,900 writes", async () => {
    requests.length = 0;
    const links = Array.from({ length: 4900 }, (_, i) => ({
      gbpReviewId: `GBP-${String(i).padStart(4, "0")}`,
      reviewId: `row-${i}`,
    }));
    const closed = await createSupabaseStore().closeLinkedReviewItems(links);
    expect(closed).toBe(2);
    expect(requests.filter((r) => r.op === "select")).toHaveLength(49);
    expect(requests.filter((r) => r.op === "update").map((r) => r.ids)).toEqual([["item-GBP-0007"], ["item-GBP-0420"]]);
  });
});

describe("run time budget", () => {
  it("salons left when the budget is spent are skipped, so the run finishes and frees the lock", async () => {
    const mappings: MappedLocation[] = ["231", "409", "500"].map((code, n) => ({
      locationId: `loc-${code}`,
      storeCode: code,
      label: `Salon ${code}`,
      accountName: "accounts/1",
      gbpLocationName: `locations/${n}`,
      gbpPlaceId: null,
      verifiedPlaceId: null,
    }));
    let t = 0;
    const client = {
      requestCount: 0,
      listReviews: vi.fn(async () => {
        t += RUN_TIME_BUDGET_MS / 2 + 1;
        return { reviews: [], averageRating: 4.8, totalReviewCount: 0, truncated: false };
      }),
    } as unknown as GbpClient;
    const finishRun = vi.fn(async () => undefined);
    const store = {
      readConfirmedMappings: vi.fn(async () => mappings),
      readStoredReviews: vi.fn(async () => []),
      readAnchor: vi.fn(async () => null),
      lookupIdsByExternalId: vi.fn(async () => new Map()),
      applyLinks: vi.fn(async () => ({ linked: 0, refreshed: 0, conflicts: 0 })),
      closeLinkedReviewItems: vi.fn(async () => 0),
      applyRemovals: vi.fn(async () => ({ removed: 0, restored: 0 })),
      recordReviewItems: vi.fn(async () => 0),
      claimRun: vi.fn(async () => "run-1"),
      touchConnection: vi.fn(async () => undefined),
      finishRun,
      recordRun: vi.fn(async () => undefined),
    } as unknown as GbpStore;
    const deps: SyncDeps = {
      client,
      store,
      limits: DEFAULT_LIMITS,
      now: () => t,
      env: { GBP_SYNC_MODE: "live", VERCEL_ENV: "production", GBP_ALLOW_LIVE_BACKFILL: "true" } as unknown as NodeJS.ProcessEnv,
      ingest: vi.fn() as unknown as SyncDeps["ingest"],
    };
    const report = await runGbpSync({ requestedMode: "live", scope: "backfill", trigger: "admin" }, deps);
    expect(report.locations.map((l) => [l.storeCode, l.status, l.errorCode ?? null])).toEqual([
      ["231", "ok", null],
      ["409", "ok", null],
      ["500", "skipped", "time_budget"],
    ]);
    expect(report.status).toBe("partial");
    expect(finishRun).toHaveBeenCalledTimes(1);
  });
});
