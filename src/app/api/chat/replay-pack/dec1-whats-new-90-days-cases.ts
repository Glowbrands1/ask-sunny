import { expect, vi } from "vitest";

import { WHATS_NEW, whatsNewFor } from "@/config/whats-new";
import { DEFAULT_PERMISSION_MATRIX, hasPermission } from "@/lib/permissions";

import { KEARNEY, STAFF, type ReplayCase } from "./cases";
import { lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * WHAT'S NEW KEEPS 90 DAYS (a Regional Director of Operations, 1 Dec 2026; CLAUDE.md §2)
 * ============================================================================
 *
 * "Pau, update for you on the "What's New" section we reviewed yesterday-- we will keep the historical updates
 * visible for 90 days. Please update accordingly."
 *
 * The page, the sidebar's dot and read_whats_new all read `whatsNewFor`, which now drops a release dated more than 90
 * days ago (Central). This case runs the real chat route with production's flags on 22 Feb 2027, when 90 days back is
 * 24 Nov 2026: the model is given the releases from 24 Nov on and none older, and is told the page keeps 90 days.
 */
const REPORT = "A Regional Director of Operations, 1 Dec 2026: \"we will keep the historical updates visible for 90 days. Please update accordingly.\"";
const FLAG = "AGENT_LOOP_ENABLED";
const ROLLOUT = "NEXT_PUBLIC_WHATS_NEW_ENABLED";

export const DEC1_WHATS_NEW_90_DAYS_CASES: ReplayCase[] = [
  {
    id: "dec1-whats-new-keeps-90-days",
    title: "\"what's new?\" on 22 Feb 2027 (a Salon Director): only the releases of the last 90 days reach the model, and it is told the page keeps 90 days",
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      vi.setSystemTime(new Date("2027-02-22T18:00:00Z"));
      t.directory(STAFF);
      t.as("salon_director", KEARNEY);
      const saved = process.env[ROLLOUT];
      process.env[ROLLOUT] = "true";
      try {
        const model = loopStandIn((view: LoopView) => (lastResult(view, "read_whats_new") ? { text: "Here's what's new." } : { tool: "read_whats_new", input: {} }));
        t.loopModel!(model);
        await t.thread().say("what's new?");
        const output = model.views.flatMap((view) => view.results.filter((result) => result.tool === "read_whats_new")).at(-1)?.output as
          | { releases?: { date: string; updates: unknown[] }[]; kept_for?: string; of?: number }
          | undefined;
        const dates = (output?.releases ?? []).map((release) => Date.parse(`${release.date} 12:00 UTC`));
        expect(dates.length, "the releases of the last 90 days reach the model").toBeGreaterThan(0);
        for (const date of dates) expect(date, "a release older than 90 days reached the model").toBeGreaterThanOrEqual(Date.parse("2026-11-24T00:00:00Z"));
        expect(output?.kept_for).toContain("90 days");
        // The model is given at most 15 updates, and says how many the page has ("of"): that count is the last 90 days'.
        const can = (role: Parameters<typeof hasPermission>[1], permission: Parameters<typeof hasPermission>[2]) => hasPermission(DEFAULT_PERMISSION_MATRIX, role, permission);
        const count = (today: string) => whatsNewFor("salon_director", can, WHATS_NEW, { today }).reduce((n, release) => n + release.entries.length, 0);
        expect(count("2027-02-22"), "older releases are left out").toBeLessThan(count("2026-12-02"));
        const shown = (output?.releases ?? []).reduce((n, release) => n + release.updates.length, 0);
        expect(output?.of ?? shown, "the model is told only the last 90 days' updates").toBe(count("2027-02-22"));
      } finally {
        if (saved === undefined) delete process.env[ROLLOUT];
        else process.env[ROLLOUT] = saved;
      }
    },
  },
];
