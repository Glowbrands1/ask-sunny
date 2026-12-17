import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * THE BUSINESS PROFILE SYNC RUNS EVERY HOUR (Pau, 17 Dec 2026: "we need to get december data correct", "can we run
 * this hourly?", "i want it to google no more apify"). Google is the only review source after the cutover, so the
 * cron is hourly, not the once-a-day fallback it was while Apify ran.
 */
describe("the Business Profile cron schedule", () => {
  it("runs /api/reviews/gbp/cron once an hour, and only once", () => {
    const vercel = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8")) as { crons?: { path: string; schedule: string }[] };
    const entries = (vercel.crons ?? []).filter((c) => c.path === "/api/reviews/gbp/cron");
    expect(entries).toHaveLength(1);
    const [minute, hour, ...rest] = entries[0].schedule.split(" ");
    expect(minute).toMatch(/^\d{1,2}$/);
    expect(hour).toBe("*");
    expect(rest).toEqual(["*", "*", "*"]);
  });
});
