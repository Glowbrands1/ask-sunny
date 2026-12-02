import { z } from "zod";

/**
 * Each L10's schedule and attendees as the Leadership Hub gives them (the partner API's "meeting-schedules" op;
 * leadership-hub docs/calendar-design.md §5d): the day, Central start time and length, who leads it and who attends
 * (names only). The Hub is the one place a schedule is set; this app only reads it. Pure.
 */
export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const DETAILS = z.object({
  key: z.string().regex(/^[a-z][a-z-]{0,40}$/),
  name: z.string().min(1).max(300),
  team: z.string().max(300).nullable().optional(),
  weekday: z.number().int().min(0).max(6).nullable(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  minutes: z.number().int().min(1).max(1440).nullable(),
  leader: z.string().max(200).nullable().optional(),
  attendees: z.array(z.string().min(1).max(200)).max(100),
  /** False when this app shows the meeting but opens it in the Leadership Hub (the Leadership and Maintenance L10s). */
  opensInApp: z.boolean().optional(),
  /**
   * 1 = every week, 2 = every other week (a district manager, 1 Dec 2026: "change the time and date of my meetings to
   * Bi-weekly"). Present only once the Hub stores it: a Hub that leaves it out does not know "every 2 weeks" yet, so this
   * app does not offer it (a save the Hub would read as weekly).
   */
  everyWeeks: z.union([z.literal(1), z.literal(2)]).optional(),
  /** For every 2 weeks: a date it is held on (YYYY-MM-DD); the weeks alternate from there. */
  firstDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});
export type MeetingDetails = z.infer<typeof DETAILS>;

export type MeetingDetailsResult = { state: "ok"; meetings: MeetingDetails[] } | { state: "off" } | { state: "failed" };

/** The Hub's list; a malformed entry is dropped, never shown half-read. */
export function parseMeetingDetails(raw: unknown): MeetingDetails[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((m) => {
    const r = DETAILS.safeParse(m);
    return r.success ? [r.data] : [];
  });
}

/** The meetings that never appear on the calendar because no day is set. */
export function noDaySet(meetings: readonly MeetingDetails[]): MeetingDetails[] {
  return meetings.filter((m) => m.weekday === null);
}

/** "9:30" -> "9:30 AM". */
export function clock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Whether the Hub can store "every 2 weeks" for this meeting (it says so by sending everyWeeks). */
export const hubKnowsEveryOtherWeek = (m: Pick<MeetingDetails, "everyWeeks">): boolean => m.everyWeeks !== undefined;

/** "Mondays at 9:00 AM CT · 90 min", "Every other Tuesday at 9:00 AM CT · 60 min", "Tuesdays · time not set · 60 min", "No day set". */
export function scheduleLabel(m: Pick<MeetingDetails, "weekday" | "startTime" | "minutes"> & Partial<Pick<MeetingDetails, "everyWeeks">>): string {
  if (m.weekday === null) return "No day set";
  const day = m.everyWeeks === 2 ? `Every other ${WEEKDAY_NAMES[m.weekday]}` : `${WEEKDAY_NAMES[m.weekday]}s`;
  return [m.startTime ? `${day} at ${clock(m.startTime)} CT` : `${day} · time not set`, m.minutes ? `${m.minutes} min` : null].filter(Boolean).join(" · ");
}

/** "BCS DM", "the stc-dm l10" -> letters and digits only, to match a meeting's key or name. */
const squash = (s: string) => s.toLowerCase().replace(/\bthe\b|\bl10s?\b/g, "").replace(/[^a-z0-9]/g, "");

/** The meetings a question names (by key or name, exact first), or all of them when it names none. */
export function pickMeetings(meetings: readonly MeetingDetails[], named?: string): MeetingDetails[] {
  const q = named ? squash(named) : "";
  if (!q) return [...meetings];
  const exact = meetings.filter((m) => squash(m.key) === q || squash(m.name) === q);
  return exact.length ? exact : meetings.filter((m) => squash(m.name).includes(q) || squash(m.key).includes(q));
}

/** Where "Open the L10" goes: this app's L10 tab, or the Leadership Hub's meeting page for one this app cannot open. */
export function meetingHref(m: { key: string; opensInApp?: boolean }, hubUrl: string | null): string {
  return m.opensInApp === false && hubUrl ? `${hubUrl}/meetings/${m.key}` : `/meetings/${m.key}`;
}

/**
 * A weekly day, Central time and length set from this app (the owner, 27 Nov 2026). Stored in the Leadership Hub (the
 * partner API's "set-meeting-schedule" op), so the Hub and both apps follow it; the Hub allows the meeting's attendees and
 * its admins, and tells the other attendees.
 */
export const MEETING_SCHEDULE_INPUT = z.object({
  key: z.string().regex(/^[a-z][a-z-]{0,40}$/),
  weekday: z.number().int().min(0).max(6).nullable(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
  minutes: z.number().int().min(5).max(480).nullable(),
  /** Every 2 weeks (sent only when the Hub says it stores it); left out means every week, as before. */
  everyWeeks: z.union([z.literal(1), z.literal(2)]).optional(),
  /** With everyWeeks 2: a date it is held on, on the chosen weekday. */
  firstDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).refine((v) => v.everyWeeks !== 2 || (v.weekday !== null && v.firstDate !== undefined && new Date(`${v.firstDate}T12:00:00Z`).getUTCDay() === v.weekday), {
  message: "Every 2 weeks needs a first date on the meeting's day",
});
export type MeetingScheduleInput = z.infer<typeof MEETING_SCHEDULE_INPUT>;
export type MeetingScheduleSaveResult = { ok: true } | { ok: false; reason: "forbidden" | "invalid" | "unavailable" | "signin" };

/**
 * "Only this date" (the owner, 27 Nov 2026: "make it recurring or just for that specific time"): one occurrence's Central
 * time and length, or cancelled; no time, no length and not cancelled puts the date back on the weekly schedule. Stored
 * in the Leadership Hub ("set-meeting-occurrence"), which tells the meeting's other attendees.
 */
export const MEETING_OCCURRENCE_INPUT = z.object({
  key: z.string().regex(/^[a-z][a-z-]{0,40}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
  minutes: z.number().int().min(5).max(480).nullable(),
  cancelled: z.boolean(),
});
export type MeetingOccurrenceInput = z.infer<typeof MEETING_OCCURRENCE_INPUT>;

/**
 * "Move it to another date" (a district manager, 1 Dec 2026: "I can't figure out how to change the date and time"): the
 * meeting is held on `to` at `time` instead of on `from`. Saved as two "Only this date" changes in the Hub, which already
 * takes any date: `to` gets the time, and `from` is cancelled (a date it usually falls on) or cleared (a date it was only
 * moved to before).
 */
export const MEETING_MOVE_INPUT = z
  .object({
    key: z.string().regex(/^[a-z][a-z-]{0,40}$/),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    minutes: z.number().int().min(5).max(480).nullable(),
  })
  .refine((v) => v.from !== v.to, { message: "Pick a different date" });
export type MeetingMoveInput = z.infer<typeof MEETING_MOVE_INPUT>;

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T12:00:00Z`) / 86_400_000);

/** Whether the meeting's regular schedule falls on this date (its weekday, and its week when every 2 weeks). */
export function isUsualDate(m: Pick<MeetingDetails, "weekday"> & Partial<Pick<MeetingDetails, "everyWeeks" | "firstDate">>, iso: string): boolean {
  if (m.weekday === null || new Date(`${iso}T12:00:00Z`).getUTCDay() !== m.weekday) return false;
  if (m.everyWeeks !== 2 || !m.firstDate) return true;
  return (((dayNumber(iso) - dayNumber(m.firstDate)) / 7) % 2 + 2) % 2 === 0;
}

/** The two occurrence saves a move is made of: the new date first, so a failure never leaves the meeting on no date. */
export function moveSteps(input: MeetingMoveInput, fromIsUsual: boolean): [MeetingOccurrenceInput, MeetingOccurrenceInput] {
  return [
    { key: input.key, date: input.to, time: input.time, minutes: input.minutes, cancelled: false },
    fromIsUsual ? { key: input.key, date: input.from, time: null, minutes: null, cancelled: true } : { key: input.key, date: input.from, time: null, minutes: null, cancelled: false },
  ];
}

/** "Mon, Nov 2" for a YYYY-MM-DD date. */
export function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}
