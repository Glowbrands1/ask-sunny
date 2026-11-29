import { describe, expect, it, vi } from "vitest";

/* The business zone is read when business-date.ts loads: production is Central. */
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_BUSINESS_TIMEZONE = "America/Chicago";
});

import type { CalendarEvent, CalendarView } from "@/lib/calendar/types";
import type { AccessScope } from "@/types";

import { readAiTraining, readCalendar, type DataToolDeps } from "./data-tools";

/**
 * ============================================================================
 * WHAT THE AI READS: OVERDUE ITEMS BEFORE TODAY, AND THE DAY SOMETHING WAS POSTED (audit, 28 Nov 2026, findings 9, 13)
 * ============================================================================
 *
 * 9. read_calendar's default window starts today, so a follow-up or an HR approval that fell due before today and is
 *    still not done never reached the model. With no `from`, the 61 days before today are read too and their overdue
 *    items are listed (`overdue_before_range`); a failed read of them is said, never "nothing overdue".
 * 13. A lesson's, video's or document's day was its UTC timestamp's first ten characters: posted at 7 PM Central on
 *    Nov 28 read "Nov 29" to the AI while the page said Nov 28. It is the business zone's day now.
 *
 * Invented manager, salon and employees only.
 */

const MANAGER: AccessScope = { level: "salon", primaryAreaId: "loc-0309", alsoCoversAreaIds: [] };
const TODAY = "2026-11-28";
const ctx = { actor: { role: "salon_director", scope: MANAGER, subject: "sd-invented", email: "sd@example.test", verified: true }, question: "what's on my calendar?", scopeId: "scope-1", today: TODAY } as never;

const event = (date: string, kind: CalendarEvent["kind"], title: string, status?: CalendarEvent["status"]): CalendarEvent =>
  ({ id: `${kind}:${date}:${title}`, source: "ask-sunny", kind, title, date, href: "/forms/monitoring", ...(status ? { status } : {}) }) as CalendarEvent;
const view = (from: string, to: string, events: CalendarEvent[]): CalendarView => ({ from, to, events, notes: [] });

function deps(loadCalendar: DataToolDeps["loadCalendar"]): DataToolDeps {
  return { loadCalendar } as unknown as DataToolDeps;
}

describe("read_calendar: overdue items from before today (finding 9)", () => {
  it("\"what's on my calendar?\" lists the follow-up that fell due on 11/20 and is still not done", async () => {
    const asked: { from: string; to: string }[] = [];
    const result = (await readCalendar(ctx, {}, deps(async (input) => {
      asked.push({ from: input.from, to: input.to });
      return input.from === TODAY
        ? view(input.from, input.to, [event("2026-12-01", "reminder", "Order lamps")])
        : view(input.from, input.to, [event("2026-11-20", "form-follow-up", "Wren Ashdown · Corrective Action Form", "overdue"), event("2026-11-02", "form-follow-up", "Done already", undefined)]);
    }))) as Record<string, unknown>;
    expect(asked).toEqual([{ from: TODAY, to: "2026-12-11" }, { from: "2026-09-28", to: "2026-11-27" }]);
    const before = result.overdue_before_range as { events: { date: string; title: string; status?: string }[]; note: string };
    expect(before.events).toEqual([expect.objectContaining({ date: "2026-11-20", title: "Wren Ashdown · Corrective Action Form", status: "overdue" })]);
    expect(before.note).toMatch(/still not done/);
  });

  it("a failed read of the days before today is said, never \"nothing overdue\"", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = (await readCalendar(ctx, {}, deps(async (input) => {
      if (input.from !== TODAY) throw new Error("test fault: the calendar could not be read");
      return view(input.from, input.to, []);
    }))) as Record<string, unknown>;
    warn.mockRestore();
    expect(result.overdue_before_range).toMatchObject({ not_loaded: true, note: expect.stringMatching(/never say nothing is overdue/) });
  });

  it("control: nothing overdue before today adds nothing; a range the manager gave is read once, as before", async () => {
    const calls: string[] = [];
    const none = (await readCalendar(ctx, {}, deps(async (input) => (calls.push(input.from), view(input.from, input.to, []))))) as Record<string, unknown>;
    expect(none).not.toHaveProperty("overdue_before_range");
    calls.length = 0;
    const given = (await readCalendar(ctx, { from: "2026-12-01", to: "2026-12-07" }, deps(async (input) => (calls.push(input.from), view(input.from, input.to, []))))) as Record<string, unknown>;
    expect(calls).toEqual(["2026-12-01"]);
    expect(given).not.toHaveProperty("overdue_before_range");
  });
});

describe("the day a lesson was posted, as the AI reads it (finding 13)", () => {
  const catalog = (publishedAt: string) => ({
    tracks: [{ id: "t1", slug: "basics", title: "AI Basics", sortOrder: 1 }],
    modules: [{ id: "m1", trackId: "t1", slug: "prompts", title: "Prompting", sortOrder: 1, adminOnly: false }],
    lessons: [{ id: "l1", trackId: "t1", moduleId: "m1", slug: "l1", title: "Writing a clear prompt", summary: "One page.", weekNumber: null, sortOrder: 1, status: "published", publishedAt }],
  });
  const posted = async (publishedAt: string) =>
    ((await readAiTraining({ actor: { role: "salon_director", scope: MANAGER }, question: "what's new in AI Training?", scopeId: "s", today: TODAY } as never, {}, { loadTrainingCatalog: async () => catalog(publishedAt) } as unknown as DataToolDeps)) as { lessons: { posted?: string }[] }).lessons[0]!.posted;

  it("posted at 7 PM Central on Nov 28 (01:00 UTC on Nov 29) is Nov 28, as the page says", async () => {
    expect(await posted("2026-11-29T01:00:00Z")).toBe("Nov 28, 2026");
  });

  it("control: posted in the morning is that day, as before", async () => {
    expect(await posted("2026-11-28T15:00:00Z")).toBe("Nov 28, 2026");
  });
});
