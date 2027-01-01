import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 30 Dec 2026, 9:33 AM Central (production chat): "google reviews" got "The Google review figures couldn't be pulled
 * just now", because the database stopped one slow read (57014). The snapshot asks once more, and no longer asks the
 * directory view for the two counts that were most of that read's work.
 */
const db = vi.hoisted(() => ({
  reads: [] as string[],
  columns: {} as Record<string, string>,
  failures: [] as { table: string; code: string }[],
  rows: {} as Record<string, unknown[]>,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => ({
    from(table: string) {
      const chain: object = new Proxy({}, {
        get(_, key) {
          if (key === "select") return (columns: string) => ((db.columns[table] = columns), chain);
          if (key !== "then") return () => chain;
          return (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
            db.reads.push(table);
            const at = db.failures.findIndex((failure) => failure.table === table);
            const failure = at < 0 ? null : db.failures.splice(at, 1)[0]!;
            const data = table === "google_review_periods" ? [{ id: "p-1", period_start: "2026-12-27" }] : (db.rows[table] ?? []);
            return Promise.resolve(failure ? { data: null, count: null, error: { code: failure.code } } : { data, count: data.length, error: null }).then(resolve, reject);
          };
        },
      });
      return chain;
    },
  }),
}));

import { loadReviewsSnapshot } from "./queries";

const ALL = { district: null, storeCode: null };
const DIRECTORY = "google_review_location_directory";
const load = () => loadReviewsSnapshot(ALL, "2026-12-30");
const readsOf = (table: string) => db.reads.filter((read) => read === table).length;

beforeEach(() => {
  db.reads = [];
  db.columns = {};
  db.failures = [];
  db.rows = {};
});

describe("a Google Reviews read the database stopped for taking too long", () => {
  it.each([DIRECTORY, "google_review_periods", "google_review_location_periods", "google_review_location_backlog", "google_reviews_enriched"])(
    "%s: is asked once more, and the figures load",
    async (table) => {
      db.failures = [{ table, code: "57014" }];
      await expect(load()).resolves.toMatchObject({ goal: { today: "2026-12-30" } });
      expect(readsOf(table)).toBe(2);
    },
  );

  it("stopped twice: fails, and is not asked a third time", async () => {
    db.failures = [{ table: DIRECTORY, code: "57014" }, { table: DIRECTORY, code: "57014" }];
    await expect(load()).rejects.toMatchObject({ code: "57014" });
    expect(readsOf(DIRECTORY)).toBe(2);
  });

  it("any other error is not asked again", async () => {
    db.failures = [{ table: DIRECTORY, code: "42501" }];
    await expect(load()).rejects.toMatchObject({ code: "42501" });
    expect(readsOf(DIRECTORY)).toBe(1);
  });

  it("the directory is not asked for its two review counts", async () => {
    await load();
    expect(db.columns[DIRECTORY]).toContain("counted_through_reviewer");
    expect(db.columns[DIRECTORY]).not.toMatch(/historical_reviews|held_reviews/);
  });

  it("a listing with no anchor still shows its historical count, from the backlog", async () => {
    const listing = { district: null, location_name: null, listing_state: "verified", counted_through_external_review_id: null };
    db.rows[DIRECTORY] = [
      { ...listing, location_id: "l-1", store_code: "143", google_location_label: "Listing 143" },
      { ...listing, location_id: "l-2", store_code: "306", google_location_label: "Listing 306" },
    ];
    db.rows.google_review_location_backlog = [{ location_id: "l-1", store_code: "143", historical_reviews: 24, rating_sum: 110 }];
    const { awaitingAnchor } = await load();
    expect(awaitingAnchor.map((row) => [row.storeCode, row.historical])).toEqual([["143", 24], ["306", 0]]);
  });
});
