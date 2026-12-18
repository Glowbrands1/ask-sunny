import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { countedAtOf, monthEndLabel, removedAfterCloseByStore, removedCountedRows, type RemovedCountedRow } from "./closed-month-changes";
import { monthlyProgress } from "./monthly-progress";

/**
 * GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED (two District Managers and a Regional Director, 10 Dec 2026): a closed
 * month's figure also says how many reviews counted in it Google removed after the month ended.
 */

const FLAG = "GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED";

/* ------------------------------------------------------------- the view's counted_at rule -- */

/** The last migration that (re)defines `google_reviews_enriched`, and the view's SQL there. */
function liveEnrichedView(): { file: string; sql: string } {
  const dir = join(process.cwd(), "supabase/migrations");
  const files = readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();
  for (const file of [...files].reverse()) {
    const text = readFileSync(join(dir, file), "utf8");
    const start = text.search(/create or replace view public\.google_reviews_enriched\b/i);
    if (start < 0) continue;
    const end = text.indexOf(";", start);
    return { file, sql: text.slice(start, end) };
  }
  throw new Error("no migration defines google_reviews_enriched");
}

const squash = (sql: string) => sql.replace(/\s+/g, " ").trim().toLowerCase();

describe("counted_at is the view's own rule, worked out without the view", () => {
  it("the live view's counted_at is the CASE countedAtOf mirrors (re-read this test when a migration changes it)", () => {
    const { file, sql } = liveEnrichedView();
    expect(file).toBe("20261129002000_google_review_removed_from_google.sql");
    const counted = /case\b[\s\S]*?\bend\s+as\s+counted_at/i.exec(sql)?.[0];
    expect(squash(counted ?? "")).toBe(
      squash(`CASE
            WHEN (r.reporting_period_id IS NULL) THEN NULL::timestamp with time zone
            WHEN (r.reporting_assignment_status = 'posted_date'::google_review_assignment_status) THEN r.google_absolute_date
            ELSE r.first_seen_at
        END AS counted_at`),
    );
    // Its id and store_code are the table's own, so a row read from google_reviews is the same review.
    expect(squash(sql)).toContain("select r.id, r.source, r.external_review_id, r.store_code,");
    // And it hides removed reviews, which is why their counted_at has to be worked out here.
    expect(squash(sql)).toContain("where (r.removed_from_google_at is null)");
  });

  it("countedAtOf: no period → none; posted_date → Google's date; otherwise first seen", () => {
    const base = { google_absolute_date: "2026-11-19T10:02:00Z", first_seen_at: "2026-11-20T12:00:00Z" };
    expect(countedAtOf({ ...base, reporting_period_id: null, reporting_assignment_status: "posted_date" })).toBeNull();
    expect(countedAtOf({ ...base, reporting_period_id: "p1", reporting_assignment_status: "posted_date" })).toBe("2026-11-19T10:02:00Z");
    expect(countedAtOf({ ...base, reporting_period_id: "p1", reporting_assignment_status: "anchor_assigned" })).toBe("2026-11-20T12:00:00Z");
    expect(countedAtOf({ ...base, reporting_period_id: "p1", reporting_assignment_status: "posted_date", google_absolute_date: null })).toBeNull();
  });

  it("removedCountedRows keeps a removed review that counted, with its counted_at", () => {
    const rows = removedCountedRows([
      { id: "a", store_code: "143", reporting_period_id: "p", reporting_assignment_status: "posted_date", google_absolute_date: "2026-11-19T10:02:00Z", first_seen_at: "2026-11-20T00:00:00Z", removed_from_google_at: "2026-12-05T12:00:00Z" },
      { id: "b", store_code: "143", reporting_period_id: null, reporting_assignment_status: null, google_absolute_date: "2026-11-19T10:02:00Z", first_seen_at: "2026-11-20T00:00:00Z", removed_from_google_at: "2026-12-05T12:00:00Z" },
      { id: "c", store_code: "143", reporting_period_id: "p", reporting_assignment_status: "posted_date", google_absolute_date: "2026-11-19T10:02:00Z", first_seen_at: "2026-11-20T00:00:00Z", removed_from_google_at: null },
    ]);
    expect(rows).toEqual([{ id: "a", store_code: "143", counted_at: "2026-11-19T10:02:00Z", removed_from_google_at: "2026-12-05T12:00:00Z" }]);
  });
});

/* -------------------------------------------------------------- removed after the month ended -- */

describe("removedAfterCloseByStore", () => {
  const months = ["2026-10", "2026-11", "2026-12"];
  const row = (id: string, countedAt: string, removedAt: string, store = "143"): RemovedCountedRow => ({ id, store_code: store, counted_at: countedAt, removed_from_google_at: removedAt });

  it("counts a review counted in a closed month and removed after it ended (Central), per store and month", () => {
    const out = removedAfterCloseByStore(
      [
        row("1", "2026-11-19T10:02:00Z", "2026-12-05T12:10:00Z"),
        row("2", "2026-11-19T10:02:00Z", "2026-12-05T12:10:00Z"),
        row("3", "2026-10-10T18:00:00Z", "2026-12-05T12:10:00Z"),
        row("4", "2026-11-19T10:02:00Z", "2026-12-05T12:10:00Z", "147"),
      ],
      ["143", "147"],
      months,
      "2026-12",
    );
    expect(out.get("143")).toEqual([1, 2, 0]);
    expect(out.get("147")).toEqual([0, 1, 0]);
  });

  it("a removal inside the month is not 'after it ended'; the month's end is midnight Central, not UTC", () => {
    const out = removedAfterCloseByStore(
      [
        row("during", "2026-11-19T10:02:00Z", "2026-11-22T12:00:00Z"),
        // 1 Dec 03:00 UTC is 30 Nov 21:00 Central: still November.
        row("late-on-the-30th", "2026-11-19T10:02:00Z", "2026-12-01T03:00:00Z"),
        // 1 Dec 06:00 UTC is 1 Dec 00:00 Central: after November ended.
        row("first-minute", "2026-11-19T10:02:00Z", "2026-12-01T06:00:00Z"),
        // Counted at 30 Nov 21:00 Central (1 Dec 03:00 UTC): a November review.
        row("counted-late", "2026-12-01T03:00:00Z", "2026-12-02T12:00:00Z"),
      ],
      ["143"],
      months,
      "2026-12",
    );
    expect(out.get("143")).toEqual([0, 2, 0]);
  });

  it("the open month, a month before the salon counted, other stores and repeated ids are left out", () => {
    const out = removedAfterCloseByStore(
      [
        row("open", "2026-12-02T18:00:00Z", "2027-01-05T12:00:00Z"),
        row("before", "2026-10-10T18:00:00Z", "2026-12-05T12:00:00Z"),
        row("dup", "2026-11-19T10:02:00Z", "2026-12-05T12:00:00Z"),
        row("dup", "2026-11-19T10:02:00Z", "2026-12-05T12:00:00Z"),
        row("other", "2026-11-19T10:02:00Z", "2026-12-05T12:00:00Z", "999"),
        row("old", "2026-01-19T10:02:00Z", "2026-12-05T12:00:00Z"),
      ],
      ["143"],
      months,
      "2026-12",
      new Map([["143", [true, false, false]]]),
    );
    expect(out.get("143")).toEqual([0, 1, 0]);
  });

  it("names the month's last day as the page and the chat say it", () => {
    expect(monthEndLabel("2026-11")).toBe("Nov 30");
    expect(monthEndLabel("2026-12")).toBe("Dec 31");
    expect(monthEndLabel("2027-02")).toBe("Feb 28");
    expect(monthEndLabel("2028-02")).toBe("Feb 29");
  });
});

/* ---------------------------------------------------------------------- in the month table -- */

describe("monthlyProgress with and without the closed-month changes", () => {
  const counted = [
    ...Array.from({ length: 6 }, (_, i) => ({ id: `n${i}`, store_code: "143", counted_at: `2026-11-0${i + 1}T18:00:00Z` })),
    { id: "d1", store_code: "143", counted_at: "2026-12-03T18:00:00Z" },
  ];
  const removed: RemovedCountedRow[] = Array.from({ length: 6 }, (_, i) => ({
    id: `burst${i}`,
    store_code: "143",
    counted_at: "2026-11-19T10:02:00Z",
    removed_from_google_at: "2026-12-05T12:10:00Z",
  }));

  it("off (no removed rows given): exactly as before, with no removedAfterClose anywhere", () => {
    const progress = monthlyProgress(counted, ["143", "147"], "2026-12-10");
    expect(JSON.stringify(progress)).not.toContain("removedAfterClose");
    expect(progress.rows[0]).toEqual({
      storeCode: "143",
      months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 6, 1],
      beforeCounting: Array(12).fill(false),
      l3: 6,
      l6: 6,
      ytd: 7,
      // Added on purpose (18 Dec 2026): each row now also carries its weekly counts for the table's "By week" view.
      weeks: expect.any(Array),
    });
  });

  it("on: the figure is unchanged (after Google's removals), and each closed month says what was removed after it ended", () => {
    const off = monthlyProgress(counted, ["143", "147"], "2026-12-10");
    const on = monthlyProgress(counted, ["143", "147"], "2026-12-10", undefined, { removed });
    const nov = on.months.indexOf("2026-11");
    expect(on.rows[0]!.months).toEqual(off.rows[0]!.months);
    expect(on.rows[0]!.months[nov]).toBe(6);
    expect(on.rows[0]!.removedAfterClose![nov]).toBe(6);
    expect(on.rows[1]!.removedAfterClose).toEqual(Array(12).fill(0));
    expect(on.total.removedAfterClose![nov]).toBe(6);
    expect(on.total.removedAfterClose![on.months.length - 1]).toBe(0);
  });
});

/* --------------------------------------------------------------------- the read is gated -- */

describe("readClosedMonthChanges", () => {
  afterEach(() => {
    delete process.env[FLAG];
    vi.doUnmock("./queries");
    vi.resetModules();
  });

  async function withLoader(loader: () => Promise<RemovedCountedRow[]>) {
    vi.resetModules();
    const spy = vi.fn(loader);
    vi.doMock("./queries", () => ({ loadRemovedAfterCloseRows: spy }));
    const { readClosedMonthChanges } = await import("./closed-month-changes-read");
    return { spy, readClosedMonthChanges };
  }

  it("off: reads nothing and gives nothing", async () => {
    const { spy, readClosedMonthChanges } = await withLoader(async () => []);
    expect(await readClosedMonthChanges("2026-12-10")).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
  });

  it("on: reads the removed reviews for the table's months", async () => {
    process.env[FLAG] = "true";
    const rows: RemovedCountedRow[] = [{ id: "a", store_code: "143", counted_at: "2026-11-19T10:02:00Z", removed_from_google_at: "2026-12-05T12:10:00Z" }];
    const { spy, readClosedMonthChanges } = await withLoader(async () => rows);
    expect(await readClosedMonthChanges("2026-12-10")).toEqual({ removed: rows });
    expect(spy).toHaveBeenCalledWith("2026-12-10");
  });

  it("on, a failed read: the figures stand as before, without the note", async () => {
    process.env[FLAG] = "true";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { readClosedMonthChanges } = await withLoader(async () => {
      throw new Error("boom");
    });
    expect(await readClosedMonthChanges("2026-12-10")).toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

/* ------------------------------------------------------------- the read, against a fake table -- */

describe("loadRemovedAfterCloseRows", () => {
  afterEach(async () => {
    (await import("@/lib/supabase/server")).__setSupabaseAdmin(null);
  });

  it("reads removed, counted, qualifying reviews from google_reviews itself and keeps those counting in the table's months", async () => {
    vi.resetModules();
    const { __setSupabaseAdmin } = await import("@/lib/supabase/server");
    const { loadRemovedAfterCloseRows } = await import("./queries");
    const calls: unknown[][] = [];
    const data = [
      { id: "nov", store_code: "143", reporting_period_id: "p", reporting_assignment_status: "posted_date", google_absolute_date: "2026-11-19T10:02:00+00:00", first_seen_at: "2026-11-19T11:00:00+00:00", removed_from_google_at: "2026-12-05T12:10:00+00:00" },
      // Counted before the table's first month (1 Jan 2026): left out.
      { id: "old", store_code: "143", reporting_period_id: "p", reporting_assignment_status: "posted_date", google_absolute_date: "2025-12-19T10:02:00+00:00", first_seen_at: "2025-12-19T11:00:00+00:00", removed_from_google_at: "2026-12-05T12:10:00+00:00" },
    ];
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "not", "eq", "order"]) {
      builder[method] = (...args: unknown[]) => {
        calls.push([method, ...args]);
        return builder;
      };
    }
    builder.range = async (...args: unknown[]) => {
      calls.push(["range", ...args]);
      return { data, error: null };
    };
    __setSupabaseAdmin({ from: (table: string) => (calls.push(["from", table]), builder) } as never);

    const rows = await loadRemovedAfterCloseRows("2026-12-10");
    expect(rows).toEqual([{ id: "nov", store_code: "143", counted_at: "2026-11-19T10:02:00+00:00", removed_from_google_at: "2026-12-05T12:10:00+00:00" }]);
    expect(calls).toContainEqual(["from", "google_reviews"]);
    expect(calls).toContainEqual(["not", "removed_from_google_at", "is", null]);
    expect(calls).toContainEqual(["not", "reporting_period_id", "is", null]);
    expect(calls).toContainEqual(["eq", "eligible_for_weekly_count", true]);
  });
});

/* ------------------------------------------------------------- the leaderboard's single month -- */

describe("the leaderboard's single closed month", () => {
  it("carries removedAfterClose per salon only when the month-by-month figures do", async () => {
    const { leaderboardPeriodView } = await import("./leaderboard-period");
    const { goalContext } = await import("./goal");
    const counted = Array.from({ length: 6 }, (_, i) => ({ id: `n${i}`, store_code: "143", counted_at: `2026-11-0${i + 2}T18:00:00Z` }));
    const removed: RemovedCountedRow[] = [{ id: "b", store_code: "143", counted_at: "2026-11-19T10:02:00Z", removed_from_google_at: "2026-12-05T12:10:00Z" }];
    const locations = [{ storeCode: "143", qualifyingMonthToDate: 1 }, { storeCode: "307", qualifyingMonthToDate: 1 }] as never;
    const goal = goalContext("2026-12-10", 10);

    const off = leaderboardPeriodView("2026-11", locations, goal, monthlyProgress(counted, ["143", "307"], "2026-12-10"));
    expect(off).not.toHaveProperty("removedAfterClose");
    expect(off!.locations[0]!.qualifyingMonthToDate).toBe(6);

    const on = leaderboardPeriodView("2026-11", locations, goal, monthlyProgress(counted, ["143", "307"], "2026-12-10", undefined, { removed }));
    expect(on!.removedAfterClose).toEqual({ "143": 1, "307": 0 });
    expect(on!.locations[0]!.qualifyingMonthToDate).toBe(6);
  });
});

describe('the leaderboard\'s "N removed by Google" note (Pau, 18 Dec 2026: "just need note saying this X removed by google in leaderboard")', () => {
  it("counts, per salon, the reviews counted in the chosen period that Google has since removed: this month, one month and L3", async () => {
    const { leaderboardPeriodView } = await import("./leaderboard-period");
    const { goalContext } = await import("./goal");
    const counted = [
      { id: "n1", store_code: "143", counted_at: "2026-11-04T18:00:00Z" },
      { id: "d1", store_code: "143", counted_at: "2026-12-04T18:00:00Z" },
    ];
    const removed: RemovedCountedRow[] = [
      { id: "r-nov", store_code: "143", counted_at: "2026-11-19T10:02:00Z", removed_from_google_at: "2026-12-05T12:10:00Z" },
      { id: "r-nov-early", store_code: "143", counted_at: "2026-11-02T10:02:00Z", removed_from_google_at: "2026-11-20T12:10:00Z" },
      { id: "r-dec", store_code: "307", counted_at: "2026-12-03T10:02:00Z", removed_from_google_at: "2026-12-08T12:10:00Z" },
    ];
    const locations = [{ storeCode: "143", qualifyingMonthToDate: 1 }, { storeCode: "307", qualifyingMonthToDate: 0 }] as never;
    const goal = goalContext("2026-12-10", 10);
    const monthly = monthlyProgress(counted, ["143", "307"], "2026-12-10", undefined, { removed });

    expect(leaderboardPeriodView("month", locations, goal, monthly)!.removedByGoogle).toEqual({ "143": 0, "307": 1 });
    expect(leaderboardPeriodView("2026-11", locations, goal, monthly)!.removedByGoogle).toEqual({ "143": 2, "307": 0 });
    expect(leaderboardPeriodView("l3", locations, goal, monthly)!.removedByGoogle).toEqual({ "143": 2, "307": 0 });
    expect(leaderboardPeriodView("month", locations, goal, monthlyProgress(counted, ["143", "307"], "2026-12-10"))).not.toHaveProperty("removedByGoogle");
  });
});
