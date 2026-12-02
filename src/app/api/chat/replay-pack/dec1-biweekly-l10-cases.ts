import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase } from "./cases";
import { lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * EVERY 2 WEEKS, AND WHERE TO CHANGE IT, REACH THE AI (a district manager, 1 Dec 2026)
 * ============================================================================
 *
 * "I tried to get on Ask Sunny and change the time and date of my meetings to Bi-weekly. I figured out how to add it to
 * the calendar but I can't figure out how to change the date and time." The Calendar and the meeting's own tab now set
 * every 2 weeks (stored by the Leadership Hub) and move one date to another. Through the real chat route, Hub stubbed:
 *   1. The Hub stores every 2 weeks: read_meeting_details gives the model "every 2 weeks" and a date it is held on.
 *   2. Asked in the manager's words: the model is told where to change it (Edit time, on the Calendar or the meeting's
 *      tab) and that it can move one date to another.
 * Invented people only.
 */
const REPORT = "A district manager, 1 Dec 2026: I can't figure out how to change the date and time (bi-weekly L10)";
const FLAG = "AGENT_LOOP_ENABLED";

const SD = { key: "stc-sd-one", name: "Example SD L10", team: "STC Salon Directors", weekday: 2, startTime: "10:00", minutes: 60, leader: "Lee Demo", attendees: ["Lee Demo", "Pat Sample"], everyWeeks: 2, firstDate: "2026-12-08" };

type DetailsOutput = { meetings?: { name: string; day: string | null; repeats?: string; a_date_it_is_held_on?: string; time_ct: string | null }[]; note?: string; error?: string };
const detailsOf = (model: ReturnType<typeof loopStandIn>) =>
  model.views.flatMap((view) => view.results.filter((result) => result.tool === "read_meeting_details")).at(-1)?.output as DetailsOutput | undefined;

async function withHub(meetings: unknown[], body: () => Promise<void>) {
  const secret = process.env.HUB_PARTNER_SECRET;
  process.env.HUB_PARTNER_SECRET = "replay-hub-secret-0123456789abcdef0123";
  vi.stubGlobal("fetch", async (url: string) => new Response(JSON.stringify({ ok: true, meetings }), { status: url.endsWith("/api/partner/l10") ? 200 : 404 }));
  try {
    await body();
  } finally {
    vi.unstubAllGlobals();
    if (secret === undefined) delete process.env.HUB_PARTNER_SECRET;
    else process.env.HUB_PARTNER_SECRET = secret;
  }
}

export const DEC1_BIWEEKLY_L10_CASES: ReplayCase[] = [
  {
    id: "dec1-biweekly-l10-reads-every-2-weeks",
    title: `"is my SD L10 bi-weekly now?" — read_meeting_details gives the model "every 2 weeks" on Tuesdays and a date it is held on`,
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) return;
      t.directory(STAFF);
      t.as("salon_director", KEARNEY);
      vi.setSystemTime(new Date("2026-12-02T16:00:00Z"));
      await withHub([SD], async () => {
        const model = loopStandIn((view: LoopView) => (lastResult(view, "read_meeting_details") ? { text: "Yes, every other Tuesday." } : { tool: "read_meeting_details", input: { meeting: "SD L10" } }));
        t.loopModel!(model);
        await t.thread().say("is my SD L10 bi-weekly now?");
        const output = detailsOf(model);
        expect(output?.error, JSON.stringify(output)).toBeUndefined();
        expect(output?.meetings?.[0]).toMatchObject({ name: "Example SD L10", day: "Tuesday", repeats: "every 2 weeks", a_date_it_is_held_on: "2026-12-08", time_ct: "10:00" });
      });
    },
  },
  {
    id: "dec1-biweekly-l10-where-to-change-date-and-time",
    title: `"I can't figure out how to change the date and time" — the model is told: Edit time, on the Calendar or the meeting's tab; every 2 weeks; move one date`,
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) return;
      t.directory(STAFF);
      t.as("salon_director", KEARNEY);
      vi.setSystemTime(new Date("2026-12-02T16:00:00Z"));
      await withHub([{ ...SD, everyWeeks: 1, firstDate: null }], async () => {
        const model = loopStandIn((view: LoopView) => (lastResult(view, "read_meeting_details") ? { text: "Open the meeting and use Edit time." } : { tool: "read_meeting_details", input: { meeting: "SD L10" } }));
        t.loopModel!(model);
        await t.thread().say("I tried to get on Ask Sunny and change the time and date of my meetings to Bi-weekly. I figured out how to add it to the calendar but I can't figure out how to change the date and time.");
        const output = detailsOf(model);
        expect(output?.meetings?.[0]).toMatchObject({ repeats: "every week" });
        expect(output?.note).toMatch(/Edit time/);
        expect(output?.note).toMatch(/meeting's own tab/);
        expect(output?.note).toMatch(/every 2 weeks/);
        expect(output?.note).toMatch(/move one date to another date/);
      });
    },
  },
];
