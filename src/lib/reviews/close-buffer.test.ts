import { describe, expect, it, vi } from "vitest";

import {
  closeBufferDays,
  closeFinalOnDay,
  closingLabel,
  closingMonthOf,
  closingNote,
  closingSyncCovered,
  closingSyncScope,
  monthClosesAt,
  type ClosingMonth,
  type CloseSyncRun,
} from "./close-buffer";
import { removedAfterCloseByStore, type RemovedCountedRow } from "./closed-month-changes";
import { leaderboardPeriodView } from "./leaderboard-period";
import { monthlyProgress } from "./monthly-progress";
import type { ReviewGoalContext } from "./goal";
import type { LocationRollup } from "./types";

/*
 * Managers, 11 and 18 Dec 2026: "a 1–2 day buffer / month-end close sync" for Google Reviews. A month closed at 00:00
 * Central on the 1st; on 10 Dec November read 10+ for salons that finished below 10 because Google removed reviews
 * after the month ended. GOOGLE_REVIEWS_CLOSE_BUFFER_ENABLED: the month before is closing for the first N days.
 */

describe("closeBufferDays (GOOGLE_REVIEWS_CLOSE_BUFFER_DAYS)", () => {
  it("defaults to 2 and takes a whole number 1–3", () => {
    expect(closeBufferDays(undefined)).toBe(2);
    expect(closeBufferDays("")).toBe(2);
    expect(closeBufferDays("1")).toBe(1);
    expect(closeBufferDays(" 3 ")).toBe(3);
  });

  it("anything out of bounds or malformed is the default, never a longer or shorter buffer", () => {
    for (const raw of ["0", "4", "-1", "2.5", "two", "30"]) expect(closeBufferDays(raw)).toBe(2);
  });
});

describe("the closing instant: 00:00 Central on the 1st plus the buffer", () => {
  it("November with 2 days closes at 00:00 Central on 3 Dec (CST, UTC-6)", () => {
    expect(closeFinalOnDay("2026-11", 2)).toBe("2026-12-03");
    expect(monthClosesAt("2026-11", 2)).toBe("2026-12-03T06:00:00.000Z");
  });

  it("buffer 1 to 3", () => {
    expect(monthClosesAt("2026-11", 1)).toBe("2026-12-02T06:00:00.000Z");
    expect(monthClosesAt("2026-11", 3)).toBe("2026-12-04T06:00:00.000Z");
  });

  it("December closes in the January after (year boundary)", () => {
    expect(closeFinalOnDay("2026-12", 2)).toBe("2027-01-03");
    expect(monthClosesAt("2026-12", 2)).toBe("2027-01-03T06:00:00.000Z");
  });

  it("October: the month ends in daylight time (05:00Z) and closes after it ends (06:00Z, 1 Nov 2026)", () => {
    expect(monthClosesAt("2026-10", 2)).toBe("2026-11-03T06:00:00.000Z");
    expect(monthClosesAt("2026-10", 1)).toBe("2026-11-02T06:00:00.000Z");
  });

  it("February 2027 closes in standard time; March 2027 in daylight time (starts 14 Mar 2027)", () => {
    expect(monthClosesAt("2027-02", 3)).toBe("2027-03-04T06:00:00.000Z");
    expect(monthClosesAt("2027-03", 1)).toBe("2027-04-02T05:00:00.000Z");
  });
});

describe("closingMonthOf: closing, awaiting the closing sync, or final", () => {
  const never = () => false;

  it("from 00:00 Central on 1 Dec to 23:59 on 2 Dec, November is closing, final on Dec 3, whatever the runs say", () => {
    const covered = vi.fn(() => true);
    for (const [today, now] of [
      ["2026-12-01", "2026-12-01T06:00:00.000Z"],
      ["2026-12-02", "2026-12-02T18:00:00.000Z"],
      ["2026-12-02", "2026-12-03T05:59:59.999Z"],
    ] as const) {
      expect(closingMonthOf({ today, now: Date.parse(now), days: 2, covered })).toEqual({
        month: "2026-11",
        finalOn: "2026-12-03",
        closesAt: "2026-12-03T06:00:00.000Z",
        state: "closing",
      });
    }
    // The runs are not asked about inside the buffer.
    expect(covered).not.toHaveBeenCalled();
  });

  it("from 00:00 Central on 3 Dec: final once a complete read of every listing ran after the instant", () => {
    const at = Date.parse("2026-12-03T06:00:00.000Z");
    expect(closingMonthOf({ today: "2026-12-03", now: at, days: 2, covered: () => true })).toBeNull();
    const covered = vi.fn(() => false);
    expect(closingMonthOf({ today: "2026-12-05", now: at + 2 * 86_400_000, days: 2, covered })).toMatchObject({
      month: "2026-11",
      state: "awaiting_sync",
    });
    expect(covered).toHaveBeenCalledWith("2026-12-03T06:00:00.000Z");
  });

  it("1 Jan 2027: December 2026 is closing, final on Jan 3", () => {
    expect(closingMonthOf({ today: "2027-01-01", now: Date.parse("2027-01-01T12:00:00Z"), days: 2, covered: never })).toMatchObject({
      month: "2026-12",
      finalOn: "2027-01-03",
      state: "closing",
    });
  });

  it("buffer 1: on 2 Dec November is past its closing instant", () => {
    expect(closingMonthOf({ today: "2026-12-02", now: Date.parse("2026-12-02T18:00:00Z"), days: 1, covered: never })).toMatchObject({
      finalOn: "2026-12-02",
      state: "awaiting_sync",
    });
  });

  it("labels and the model's note", () => {
    const closing: ClosingMonth = { month: "2026-11", finalOn: "2026-12-03", closesAt: "2026-12-03T06:00:00.000Z", state: "closing" };
    expect(closingLabel(closing)).toBe("Closing — final on Dec 3");
    expect(closingLabel({ ...closing, state: "awaiting_sync" })).toBe("Closing — final once the closing sync runs");
    expect(closingNote(closing, "Nov")).toContain("Nov is CLOSING, not final (Closing — final on Dec 3).");
    expect(closingNote(closing, "Nov")).toContain("can still change");
    expect(closingNote({ ...closing, state: "awaiting_sync" }, "Nov")).toContain("it becomes final once that sync runs");
  });
});

describe("closingSyncCovered: a complete read of every listing at or after the closing instant", () => {
  const closesAt = "2026-12-03T06:00:00.000Z";
  const run = (startedAt: string, locations: CloseSyncRun["locations"], mode = "live"): CloseSyncRun => ({ startedAt, mode, locations });
  const ok = (storeCode: string, complete = true) => ({ storeCode, status: "ok", complete });

  it("covered by the first run after the instant that read every listing completely", () => {
    expect(closingSyncCovered(closesAt, [run("2026-12-03T06:45:00Z", [ok("140"), ok("143")])], ["140", "143"])).toEqual({ covered: true, missing: [] });
  });

  it("a run before the instant, a dry run, an incomplete or failed read do not count", () => {
    const runs = [
      run("2026-12-03T05:45:00Z", [ok("140"), ok("143")]),
      run("2026-12-03T06:45:00Z", [ok("140"), ok("143")], "dry_run"),
      run("2026-12-03T07:45:00Z", [ok("140", false), { storeCode: "143", status: "failed", complete: false }]),
    ];
    expect(closingSyncCovered(closesAt, runs, ["140", "143"])).toEqual({ covered: false, missing: ["140", "143"] });
  });

  it("runs are put together: a run the time budget cut short is finished by the next", () => {
    const runs = [
      run("2026-12-03T06:45:00Z", [ok("140"), { storeCode: "231", status: "skipped", complete: false }]),
      run("2026-12-03T07:45:00Z", [ok("231")]),
    ];
    expect(closingSyncCovered(closesAt, runs.slice(0, 1), ["140", "231"])).toEqual({ covered: false, missing: ["231"] });
    expect(closingSyncCovered(closesAt, runs, ["140", "231"])).toEqual({ covered: true, missing: [] });
  });

  it("no listing to read is not covered", () => {
    expect(closingSyncCovered(closesAt, [run("2026-12-03T06:45:00Z", [ok("140")])], [])).toEqual({ covered: false, missing: [] });
  });

  it("a complete read whose removals were refused (the cap) does not close the month (Codex review, 21 Dec 2026)", () => {
    const refusedRead = { ...ok("140"), removalsRefused: true };
    expect(closingSyncCovered(closesAt, [run("2026-12-03T06:45:00Z", [refusedRead, ok("143")])], ["140", "143"])).toEqual({ covered: false, missing: ["140"] });
    expect(
      closingSyncCovered(closesAt, [run("2026-12-03T06:45:00Z", [refusedRead, ok("143")]), run("2026-12-03T07:45:00Z", [ok("140")])], ["140", "143"]),
    ).toEqual({ covered: true, missing: [] });
  });
});

describe("closingSyncScope: the cron reads the listings still to read while the month awaits its closing sync", () => {
  const awaiting: ClosingMonth = { month: "2026-11", finalOn: "2026-12-03", closesAt: "2026-12-03T06:00:00.000Z", state: "awaiting_sync" };
  const base = { baseScope: "incremental" as const, enabled: true, backfillAllowed: true, closing: awaiting, missing: ["231"] };

  it("awaiting: a full read of the missing listings", () => {
    expect(closingSyncScope(base)).toEqual({ scope: "backfill", storeCodes: ["231"] });
  });

  it("otherwise the routine scope, every listing", () => {
    expect(closingSyncScope({ ...base, enabled: false })).toEqual({ scope: "incremental" });
    expect(closingSyncScope({ ...base, backfillAllowed: false })).toEqual({ scope: "incremental" });
    expect(closingSyncScope({ ...base, baseScope: "backfill" })).toEqual({ scope: "backfill" });
    expect(closingSyncScope({ ...base, closing: { ...awaiting, state: "closing" } })).toEqual({ scope: "incremental" });
    expect(closingSyncScope({ ...base, closing: null })).toEqual({ scope: "incremental" });
    expect(closingSyncScope({ ...base, missing: [] })).toEqual({ scope: "incremental" });
  });
});

describe("removedAfterClose with the buffer: only removals at or after the closing instant", () => {
  const months = ["2026-10", "2026-11", "2026-12"];
  const removal = (id: string, at: string): RemovedCountedRow => ({ id, store_code: "143", counted_at: "2026-11-19T16:02:00Z", removed_from_google_at: at });
  const rows = [
    removal("a", "2026-12-01T12:00:00Z"), // inside the buffer
    removal("b", "2026-12-03T05:59:59Z"), // the last moment of the buffer
    removal("c", "2026-12-03T06:00:00Z"), // the closing instant
    removal("d", "2026-12-05T12:10:00Z"),
    removal("e", "2026-11-25T12:00:00Z"), // inside November: never "after close"
  ];

  it("off (no days): every removal after Nov 30, as before", () => {
    expect(removedAfterCloseByStore(rows, ["143"], months, "2026-12").get("143")).toEqual([0, 4, 0]);
  });

  it("2 days: a removal on 1 or 2 Dec simply lowered the figure; from 00:00 Central on 3 Dec it is removed after close", () => {
    expect(removedAfterCloseByStore(rows, ["143"], months, "2026-12", new Map(), 2).get("143")).toEqual([0, 2, 0]);
  });

  it("1 and 3 days", () => {
    expect(removedAfterCloseByStore(rows, ["143"], months, "2026-12", new Map(), 1).get("143")).toEqual([0, 3, 0]);
    expect(removedAfterCloseByStore(rows, ["143"], months, "2026-12", new Map(), 3).get("143")).toEqual([0, 1, 0]);
  });
});

describe("monthlyProgress and the leaderboard carry the closing month", () => {
  const counted = [{ id: "r1", store_code: "143", counted_at: "2026-11-10T18:00:00Z" }];
  const closing: ClosingMonth = { month: "2026-11", finalOn: "2026-12-03", closesAt: "2026-12-03T06:00:00.000Z", state: "closing" };

  it("off: byte-identical to the call without the buffer", () => {
    const before = monthlyProgress(counted, ["143"], "2026-12-02", undefined, { removed: [] });
    const off = monthlyProgress(counted, ["143"], "2026-12-02", undefined, { removed: [] }, undefined);
    expect(JSON.stringify(off)).toBe(JSON.stringify(before));
    expect(off).not.toHaveProperty("closing");
  });

  it("on: the closing month is carried; once final (null) nothing is", () => {
    expect(monthlyProgress(counted, ["143"], "2026-12-02", undefined, undefined, { days: 2, closing }).closing).toEqual(closing);
    expect(monthlyProgress(counted, ["143"], "2026-12-05", undefined, undefined, { days: 2, closing: null })).not.toHaveProperty("closing");
  });

  it("the leaderboard's single-month period for November says it is closing; October does not", () => {
    const monthly = monthlyProgress(counted, ["143"], "2026-12-02", undefined, undefined, { days: 2, closing });
    const locations = [{ storeCode: "143", qualifyingMonthToDate: 0 } as LocationRollup];
    const goal = { target: 10, paceTarget: 1 } as ReviewGoalContext;
    expect(leaderboardPeriodView("2026-11", locations, goal, monthly)?.closing).toEqual(closing);
    expect(leaderboardPeriodView("2026-10", locations, goal, monthly)).not.toHaveProperty("closing");
  });
});
