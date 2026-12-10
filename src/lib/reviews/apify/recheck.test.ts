import { describe, expect, it } from "vitest";

import { previousMonthStart, recentMonthsFloor, recheckRecentMonthsCutoff } from "./recheck";

/**
 * GOOGLE_REVIEWS_RECHECK_RECENT_MONTHS_ENABLED (10 Dec 2026): an incremental run's cutoff is never later than 00:00
 * Central on the 1st of the previous calendar month, so every daily run re-reads this month and last.
 */
describe("the recent-months floor", () => {
  it("is 00:00 Central on the 1st of the previous month (CST in winter: UTC-6)", () => {
    // 10 Dec 2026, noon Central: the floor is 1 Nov 2026 00:00 CDT (UTC-5; clocks went back on 1 Nov at 02:00).
    expect(recentMonthsFloor(Date.parse("2026-12-10T18:00:00Z"))).toBe("2026-11-01T05:00:00.000Z");
    // 15 Jan 2027: 1 Dec 2026 00:00 CST (UTC-6).
    expect(recentMonthsFloor(Date.parse("2027-01-15T18:00:00Z"))).toBe("2026-12-01T06:00:00.000Z");
  });

  it("January reaches back to the December before", () => {
    expect(previousMonthStart("2027-01-01")).toBe("2026-12-01");
    expect(previousMonthStart("2027-01-31")).toBe("2026-12-01");
    expect(recentMonthsFloor(Date.parse("2027-01-01T06:00:00Z"))).toBe("2026-12-01T06:00:00.000Z");
  });

  it("follows the Central calendar, not UTC's, around midnight on the 1st", () => {
    // 1 Dec 2026 03:00 UTC is still 30 Nov 21:00 Central: the previous month is October.
    expect(recentMonthsFloor(Date.parse("2026-12-01T03:00:00Z"))).toBe("2026-10-01T05:00:00.000Z");
    // 1 Dec 2026 06:00 UTC is 1 Dec 00:00 Central: the previous month is November.
    expect(recentMonthsFloor(Date.parse("2026-12-01T06:00:00Z"))).toBe("2026-11-01T05:00:00.000Z");
  });

  it("handles a daylight-saving month (March: 1 Mar is CST, 1 Apr is CDT)", () => {
    expect(recentMonthsFloor(Date.parse("2027-04-10T17:00:00Z"))).toBe("2027-03-01T06:00:00.000Z");
    expect(recentMonthsFloor(Date.parse("2027-05-10T17:00:00Z"))).toBe("2027-04-01T05:00:00.000Z");
  });
});

describe("the cutoff a daily run sends with the recheck on", () => {
  const now = Date.parse("2026-12-03T12:00:00Z"); // 3 Dec, 06:00 Central: the daily run's hour

  it("a cutoff after the floor is moved back to it (production, 1–4 Dec: the cutoff was ~1 Dec, past the 19 Nov burst)", () => {
    expect(recheckRecentMonthsCutoff("2026-12-01T09:00:00.000Z", now)).toBe("2026-11-01T05:00:00.000Z");
  });

  it("a cutoff already at or before the floor is kept: earlier only fetches more", () => {
    expect(recheckRecentMonthsCutoff("2026-10-20T00:00:00.000Z", now)).toBe("2026-10-20T00:00:00.000Z");
    expect(recheckRecentMonthsCutoff("2026-11-01T05:00:00.000Z", now)).toBe("2026-11-01T05:00:00.000Z");
  });

  it("no cutoff stays none (the run already reads each salon's newest reviews up to the limit)", () => {
    expect(recheckRecentMonthsCutoff(null, now)).toBeNull();
  });

  it("an unreadable cutoff is sent as the floor", () => {
    expect(recheckRecentMonthsCutoff("not a date", now)).toBe("2026-11-01T05:00:00.000Z");
  });
});
