import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/l10/partner/client.server", () => ({ callHub: vi.fn() }));

import { moveMeetingInHub, setMeetingScheduleInHub } from "./hub";
import { MEETING_MOVE_INPUT, MEETING_SCHEDULE_INPUT, isUsualDate, moveSteps, parseMeetingDetails, scheduleLabel, type MeetingDetails } from "./meeting-details";

/**
 * A district manager, 1 Dec 2026 (by email, passed on by their regional director: "I couldn't either LOL"):
 *   "I tried to get on Ask Sunny and change the time and date of my meetings to Bi-weekly. I figured out how to add it to
 *   the calendar but I can't figure out how to change the date and time."
 * Every 2 weeks is stored by the Leadership Hub (it sends everyWeeks once it can); moving one date to another is two
 * "Only this date" saves the Hub already takes. Invented people only.
 */
const REPORT = "I tried to get on Ask Sunny and change the time and date of my meetings to Bi-weekly";

const SD: MeetingDetails = { key: "stc-sd-one", name: "Example SD L10", team: "STC Salon Directors", weekday: 2, startTime: "10:00", minutes: 60, leader: "Lee Demo", attendees: ["Lee Demo", "Pat Sample"] };
const SD_BIWEEKLY: MeetingDetails = { ...SD, everyWeeks: 2, firstDate: "2026-12-01" };

type Call = Parameters<typeof moveMeetingInHub>[2];
function fakeHub(meetings: unknown[], failOn?: (body: Record<string, unknown>) => boolean) {
  const sent: { op: string; body?: Record<string, unknown> }[] = [];
  const call = vi.fn(async (op: string, _email: string, body?: Record<string, unknown>) => {
    sent.push({ op, body });
    if (op === "meeting-schedules") return { status: 200, body: { ok: true, meetings } };
    if (body && failOn?.(body)) return { status: 500, body: {} };
    return { status: 200, body: { ok: true } };
  }) as unknown as Call;
  return { call, sent };
}

describe(`"${REPORT}": every 2 weeks`, () => {
  it("reads every 2 weeks from the Hub, and says it in words", () => {
    expect(parseMeetingDetails([SD_BIWEEKLY])).toEqual([SD_BIWEEKLY]);
    expect(scheduleLabel(SD_BIWEEKLY)).toBe("Every other Tuesday at 10:00 AM CT · 60 min");
    expect(scheduleLabel(SD)).toBe("Tuesdays at 10:00 AM CT · 60 min");
  });

  it("knows which Tuesdays are meeting days", () => {
    expect(isUsualDate(SD_BIWEEKLY, "2026-12-01")).toBe(true);
    expect(isUsualDate(SD_BIWEEKLY, "2026-12-08")).toBe(false);
    expect(isUsualDate(SD_BIWEEKLY, "2026-12-15")).toBe(true);
    expect(isUsualDate(SD_BIWEEKLY, "2026-11-17")).toBe(true);
    expect(isUsualDate(SD_BIWEEKLY, "2026-12-02")).toBe(false);
    expect(isUsualDate(SD, "2026-12-08")).toBe(true);
  });

  it("needs a first date on the chosen day", () => {
    expect(MEETING_SCHEDULE_INPUT.safeParse({ key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60, everyWeeks: 2, firstDate: "2026-12-01" }).success).toBe(true);
    expect(MEETING_SCHEDULE_INPUT.safeParse({ key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60, everyWeeks: 2 }).success).toBe(false);
    expect(MEETING_SCHEDULE_INPUT.safeParse({ key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60, everyWeeks: 2, firstDate: "2026-12-02" }).success).toBe(false);
  });

  it("sends every 2 weeks to the Hub, and nothing new when it is not asked for", async () => {
    const { call, sent } = fakeHub([]);
    await setMeetingScheduleInHub("lee@example.test", { key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60, everyWeeks: 2, firstDate: "2026-12-01" }, call);
    await setMeetingScheduleInHub("lee@example.test", { key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60 }, call);
    expect(sent[0]).toEqual({ op: "set-meeting-schedule", body: { key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60, everyWeeks: 2, firstDate: "2026-12-01" } });
    expect(sent[1]).toEqual({ op: "set-meeting-schedule", body: { key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60 } });
  });
});

describe(`"I can't figure out how to change the date and time": move one date to another`, () => {
  it("adds the new date first, then cancels the usual date", async () => {
    const { call, sent } = fakeHub([SD]);
    const r = await moveMeetingInHub("lee@example.test", { key: "stc-sd-one", from: "2026-12-08", to: "2026-12-10", time: "13:00", minutes: 60 }, call);
    expect(r).toEqual({ ok: true });
    expect(sent.filter((s) => s.op === "set-meeting-occurrence").map((s) => s.body)).toEqual([
      { key: "stc-sd-one", date: "2026-12-10", time: "13:00", minutes: 60, cancelled: false },
      { key: "stc-sd-one", date: "2026-12-08", time: null, minutes: null, cancelled: true },
    ]);
  });

  it("a date it was only moved to is cleared, not cancelled", () => {
    const [, remove] = moveSteps({ key: "stc-sd-one", from: "2026-12-10", to: "2026-12-11", time: "13:00", minutes: 60 }, isUsualDate(SD, "2026-12-10"));
    expect(remove).toEqual({ key: "stc-sd-one", date: "2026-12-10", time: null, minutes: null, cancelled: false });
  });

  it("says so when the new date saved but the old one did not", async () => {
    const { call } = fakeHub([SD], (body) => body.cancelled === true);
    expect(await moveMeetingInHub("lee@example.test", { key: "stc-sd-one", from: "2026-12-08", to: "2026-12-10", time: "13:00", minutes: 60 }, call)).toEqual({ ok: false, reason: "partial" });
  });

  it("a meeting the Hub does not list for this person is refused, and nothing is saved", async () => {
    const { call, sent } = fakeHub([]);
    expect(await moveMeetingInHub("pat@example.test", { key: "stc-sd-one", from: "2026-12-08", to: "2026-12-10", time: "13:00", minutes: 60 }, call)).toEqual({ ok: false, reason: "forbidden" });
    expect(sent.some((s) => s.op === "set-meeting-occurrence")).toBe(false);
  });

  it("refuses moving a date onto itself", () => {
    expect(MEETING_MOVE_INPUT.safeParse({ key: "stc-sd-one", from: "2026-12-08", to: "2026-12-08", time: "13:00", minutes: 60 }).success).toBe(false);
  });
});
