// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CalendarEvent } from "@/lib/calendar/types";
import { CalendarView, PEEK_DELAY_MS, cellSummary, dayLabel, monthLabel, placePopover } from "./calendar-view";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("./actions", () => ({ saveReminderAction: vi.fn(), deleteReminderAction: vi.fn(), saveMeetingScheduleAction: vi.fn(), saveMeetingOccurrenceAction: vi.fn(), moveMeetingAction: vi.fn() }));

/* Invented people only. */
const fu = (n: number, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({ id: `sunny:follow-up:${n}`, source: "ask-sunny", kind: "form-follow-up", title: `Avery Sample · Coaching Form ${n}`, date: "2026-11-30", href: `/forms/monitoring?followup=open&employee=Avery%20Sample`, ...extra });
const EVENTS: CalendarEvent[] = [
  { id: "hub:meeting:stc-dm:2026-11-30", source: "leadership-hub", kind: "meeting", title: "STC DM L10", date: "2026-11-30", startTime: "10:00", minutes: 90, href: "/meetings/stc-dm", meetingKey: "stc-dm" },
  fu(1, { status: "overdue" }),
  fu(2),
  fu(3),
  { id: "sunny:hr-approval:h1", source: "ask-sunny", kind: "hr-approval", title: "With HR: Policy Review · Blake Example", date: "2026-11-30", href: "/forms/hr-approval/h1" },
  { id: "sunny:reminder:a", source: "ask-sunny", kind: "reminder", title: "Order lamps", date: "2026-11-30", href: "/calendar", visibility: "only_me", mine: true, reminderId: "11111111-1111-1111-1111-111111111111" },
  { id: "sunny:reminder:b", source: "ask-sunny", kind: "reminder", title: "Prep huddle", date: "2026-11-30", href: "/calendar", visibility: "my_team", mine: false, by: "Casey Example", reminderId: "22222222-2222-2222-2222-222222222222" },
];
const view = (events = EVENTS, notes: string[] = []) => ({ from: "2026-11-01", to: "2026-12-12", events, notes });

afterEach(() => cleanup());

describe("Calendar (month view)", () => {
  it("shows the month, a note per failed source and filter chips with this month's counts", () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view(EVENTS, ["Couldn't load meetings and reminders from the Leadership Hub just now. Showing everything else. Refresh to try again."])} save={vi.fn()} remove={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "November 2026" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/Leadership Hub/);
    expect(screen.getByRole("button", { name: /Form follow-ups/ }).textContent).toMatch(/3$/);
    expect(screen.getByRole("button", { name: /Reminders/ }).textContent).toMatch(/2$/);
  });

  it("keeps a busy day readable: two events, then counts per type", () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} save={vi.fn()} remove={vi.fn()} />);
    const cell = screen.getByRole("button", { name: "Monday, Nov 30: 7 events" });
    expect(within(cell).getByText("+2 follow-ups")).toBeTruthy();
    expect(within(cell).getByText("+1 approval")).toBeTruthy();
    expect(within(cell).getByText("+2 reminders")).toBeTruthy();
  });

  it("today's panel links to the form and the L10 tab, shows overdue, and lets only the owner delete a reminder", async () => {
    const remove = vi.fn(async () => ({ ok: true }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} save={vi.fn()} remove={remove} />);
    const day = within(screen.getByRole("region", { name: "Monday, Nov 30" }));
    expect(day.getByRole("link", { name: "STC DM L10" }).getAttribute("href")).toBe("/meetings/stc-dm");
    expect(day.getByText("10:00 AM CT · 90 min")).toBeTruthy();
    expect(day.getByText("Overdue")).toBeTruthy();
    expect(day.getByText(/from Casey Example/)).toBeTruthy();
    expect(day.queryByRole("button", { name: "Delete reminder Prep huddle" })).toBeNull();
    await userEvent.click(day.getByRole("button", { name: "Delete reminder Order lamps" }));
    expect(remove).toHaveBeenCalledWith("11111111-1111-1111-1111-111111111111");
  });

  it("+ New event saves a reminder as the person, Only me by default", async () => {
    const save = vi.fn(async () => ({ ok: true as const, id: "x", already: false }));
    render(<CalendarView month="2026-11" today="2026-11-30" view={view([])} save={save} remove={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "+ New event" }));
    await userEvent.type(screen.getByLabelText("Title"), "Order lamps");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ title: "Order lamps", date: "2026-11-30", time: null, visibility: "only_me" }));
  });

  it("formats labels", () => {
    expect(dayLabel("2026-12-01")).toBe("Tuesday, Dec 1");
    expect(monthLabel("2027-01")).toBe("January 2027");
    expect(cellSummary(EVENTS.slice(0, 2)).more).toEqual([]);
  });
});

describe("Calendar (L10 details from the Leadership Hub)", () => {
  /* Invented people only. */
  const MEETINGS = [
    { key: "stc-dm", name: "STC DM L10", team: "STC District Managers", weekday: 1, startTime: "10:00", minutes: 90, leader: "Robin Example", attendees: ["Robin Example", "Pat Sample"] },
    { key: "stc-sd-one", name: "Example SD L10", team: null, weekday: null, startTime: null, minutes: 60, leader: "Lee Demo", attendees: ["Lee Demo"] },
  ];
  // Changed on purpose (the owner, 27 Nov 2026: "need an edit here for the time not have to go inside the actual app"): the
  // panel no longer links to the Leadership Hub to set a time; someone who may edit gets "Edit time" right here instead.
  it("a meeting opens its details, read-only, with Open the L10 and no Leadership Hub link", async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} meetings={MEETINGS} save={vi.fn()} remove={vi.fn()} />);
    await userEvent.click(screen.getAllByRole("button", { name: "STC DM L10: details" })[0]!);
    const panel = screen.getByRole("region", { name: "STC DM L10 details" });
    expect(panel.textContent).toMatch(/Mondays at 10:00 AM CT · 90 min/);
    expect(within(panel).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Robin Example", "Pat Sample"]);
    expect(within(panel).getByRole("link", { name: "Open the L10" }).getAttribute("href")).toBe("/meetings/stc-dm");
    expect(within(panel).queryByRole("link", { name: /Leadership Hub/ })).toBeNull();
    expect(within(panel).queryByRole("button", { name: /Save|Edit/ })).toBeNull();
  });
  it('lists the L10s with no day set, each opening its details with "Time not set"', async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} meetings={MEETINGS} save={vi.fn()} remove={vi.fn()} />);
    const list = screen.getByRole("region", { name: "No day set" });
    await userEvent.click(within(list).getByRole("button", { name: "Example SD L10: details" }));
    const panel = screen.getByRole("region", { name: "Example SD L10 details" });
    expect(panel.textContent).toMatch(/No day set/);
    expect(panel.textContent).toMatch(/Time not set/);
    // Changed on purpose (the owner, 27 Nov 2026): no "set it in the Leadership Hub"; who may edit it here is said instead.
    expect(panel.textContent).toMatch(/Only this meeting's attendees and admins can change its time/);
  });
});

/**
 * The owner, 27 Nov 2026, on the live Calendar as an admin with only the STC DM L10 plotted: "can u ask it to plot the
 * calendar pls for all meetings recurring DM L10 etc". The Leadership Hub now sends the Leadership and Maintenance L10s
 * too, marked opensInApp false: they are plotted and open in the Hub. The SD L10s with no day are listed as "day not
 * set", and an admin sets their day and time here (saved in the Hub). Invented people only.
 */
describe("Calendar: every recurring L10 (the owner, 27 Nov 2026)", () => {
  const HUB = "https://hub.example.test";
  const ALL: CalendarEvent[] = [
    { id: "hub:meeting:leadership:2026-11-30", source: "leadership-hub", kind: "meeting", title: "Leadership L10", date: "2026-11-30", startTime: "09:00", minutes: 90, href: `${HUB}/meetings/leadership`, meetingKey: "leadership" },
    { id: "hub:meeting:stc-dm:2026-11-30", source: "leadership-hub", kind: "meeting", title: "STC DM L10", date: "2026-11-30", minutes: 90, href: "/meetings/stc-dm", meetingKey: "stc-dm" },
    { id: "hub:meeting:maintenance:2026-11-25", source: "leadership-hub", kind: "meeting", title: "Maintenance L10", date: "2026-11-25", minutes: 60, href: `${HUB}/meetings/maintenance`, meetingKey: "maintenance" },
  ];
  const MEETINGS = [
    { key: "leadership", name: "Leadership L10", team: "Executive Team", weekday: 1, startTime: "09:00", minutes: 90, leader: "Robin Example", attendees: ["Robin Example"], opensInApp: false },
    { key: "maintenance", name: "Maintenance L10", team: "Maintenance Crew", weekday: 3, startTime: null, minutes: 60, leader: "Pat Sample", attendees: ["Pat Sample"], opensInApp: false },
    { key: "stc-dm", name: "STC DM L10", team: "STC District Managers", weekday: 1, startTime: null, minutes: 90, leader: "Lee Demo", attendees: ["Lee Demo"] },
    { key: "stc-sd-one", name: "Example SD L10", team: null, weekday: null, startTime: null, minutes: 60, leader: "Casey Example", attendees: ["Casey Example"] },
  ];
  const UNSET = "Example SD L10";

  it('"plot the calendar pls for all meetings recurring DM L10 etc": the Leadership, STC DM and Maintenance L10s are all on the calendar', () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view(ALL)} meetings={MEETINGS} hubUrl={HUB} save={vi.fn()} remove={vi.fn()} />);
    for (const name of ["Leadership L10", "STC DM L10", "Maintenance L10"]) expect(screen.getAllByRole("button", { name: `${name}: details` }).length).toBeGreaterThan(0);
  });

  it("a meeting this app only shows opens in the Leadership Hub, not this app's L10 tab", async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view(ALL)} meetings={MEETINGS} hubUrl={HUB} save={vi.fn()} remove={vi.fn()} />);
    await userEvent.click(screen.getAllByRole("button", { name: "Leadership L10: details" })[0]!);
    const panel = screen.getByRole("region", { name: "Leadership L10 details" });
    expect(within(panel).getByRole("link", { name: "Open the L10 in the Leadership Hub" }).getAttribute("href")).toBe(`${HUB}/meetings/leadership`);
  });

  it('an admin sets a meeting\'s day and time from "day not set"; it is saved in the Hub and the calendar reloads', async () => {
    const saveSchedule = vi.fn().mockResolvedValue({ ok: true });
    render(<CalendarView month="2026-11" today="2026-11-30" view={view(ALL)} meetings={MEETINGS} hubUrl={HUB} canEditSchedules saveSchedule={saveSchedule} save={vi.fn()} remove={vi.fn()} />);
    const list = screen.getByRole("region", { name: "No day set" });
    expect(list.textContent).toMatch(/day not set/);
    await userEvent.click(within(list).getByRole("button", { name: `Set ${UNSET} day and time` }));
    const form = screen.getByRole("form", { name: `Set ${UNSET} day and time` });
    await userEvent.selectOptions(within(form).getByRole("combobox"), "Tuesday");
    await userEvent.type(form.querySelector('input[type="time"]') as HTMLInputElement, "10:30");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: MEETINGS[3]!.key, weekday: 2, time: "10:30", minutes: 60 });
    expect(screen.queryByRole("form", { name: `Set ${UNSET} day and time` })).toBeNull();
  });

  it("a refused save says why, and someone who may not edit gets no editor", async () => {
    const saveSchedule = vi.fn().mockResolvedValue({ ok: false, reason: "forbidden" });
    render(<CalendarView month="2026-11" today="2026-11-30" view={view(ALL)} meetings={MEETINGS} hubUrl={HUB} canEditSchedules saveSchedule={saveSchedule} save={vi.fn()} remove={vi.fn()} />);
    await userEvent.click(within(screen.getByRole("region", { name: "No day set" })).getByRole("button", { name: `Set ${UNSET} day and time` }));
    await userEvent.click(within(screen.getByRole("form", { name: `Set ${UNSET} day and time` })).getByRole("button", { name: "Save" }));
    // Since the owner's 27 Nov 2026 request a meeting's attendees may change its time too, so the refusal names them
    // (it said "Only Leadership Hub admins"; changed on purpose).
    expect(screen.getByRole("alert").textContent).toMatch(/Only this meeting's attendees and admins/);
    cleanup();
    render(<CalendarView month="2026-11" today="2026-11-30" view={view(ALL)} meetings={MEETINGS} hubUrl={HUB} save={vi.fn()} remove={vi.fn()} />);
    expect(within(screen.getByRole("region", { name: "No day set" })).queryByRole("button", { name: /Set .* day and time/ })).toBeNull();
  });

  it("a struck-through filter chip is only toggled off: it starts on, hides its events when pressed, and shows them again", async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} save={vi.fn()} remove={vi.fn()} />);
    const chip = screen.getByRole("button", { name: /Form follow-ups/ });
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(chip.className).not.toMatch(/line-through/);
    await userEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(chip.className).toMatch(/line-through/);
    await userEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
  });
});

/**
 * The owner, 27 Nov 2026, on a day panel showing "Time not set · STC DM L10": "ability to edit times pls and make it
 * recurring or just for that specific time and get people notified for time changes if they are attendee for ALL apps".
 * Click the time to edit it; choose "Every week" or "Only this date". Who may, and who is told, is the Leadership Hub's.
 * Invented people only.
 */
describe("Calendar: edit a meeting's time, every week or only this date (the owner, 27 Nov 2026)", () => {
  const MEETING = { key: "stc-dm", name: "STC DM L10", team: null, weekday: 1, startTime: null, minutes: 90, leader: "Lee Demo", attendees: ["Lee Demo"] };
  const DAY: CalendarEvent = { id: "hub:meeting:stc-dm:2026-11-02", source: "leadership-hub", kind: "meeting", title: "STC DM L10", date: "2026-11-02", minutes: 90, href: "/meetings/stc-dm", meetingKey: "stc-dm" };
  const v = (events: CalendarEvent[]) => ({ from: "2026-11-01", to: "2026-12-12", events, notes: [] });

  it('clicking "Time not set" on Mon, Nov 2 opens the editor; "Only this date" saves that date only', async () => {
    const saveSchedule = vi.fn();
    const saveOccurrence = vi.fn().mockResolvedValue({ ok: true });
    render(<CalendarView month="2026-11" today="2026-11-02" view={v([DAY])} meetings={[MEETING]} canEditSchedules saveSchedule={saveSchedule} saveOccurrence={saveOccurrence} save={vi.fn()} remove={vi.fn()} />);
    await userEvent.click(screen.getAllByRole("button", { name: /STC DM L10 on 2026-11-02: edit time \(Time not set\)/ })[0]!);
    const form = screen.getByRole("form", { name: "Set STC DM L10 day and time" });
    await userEvent.click(within(form).getByRole("radio", { name: "Only this date (Mon, Nov 2)" }));
    await userEvent.type(form.querySelector('input[type="time"]') as HTMLInputElement, "11:30");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveOccurrence).toHaveBeenCalledWith({ key: "stc-dm", date: "2026-11-02", time: "11:30", minutes: 90, cancelled: false });
    expect(saveSchedule).not.toHaveBeenCalled();
  });

  it('"Every week" changes the weekly time; one date can be cancelled', async () => {
    const saveSchedule = vi.fn().mockResolvedValue({ ok: true });
    const saveOccurrence = vi.fn().mockResolvedValue({ ok: true });
    render(<CalendarView month="2026-11" today="2026-11-02" view={v([DAY])} meetings={[MEETING]} canEditSchedules saveSchedule={saveSchedule} saveOccurrence={saveOccurrence} save={vi.fn()} remove={vi.fn()} />);
    const edit = () => userEvent.click(screen.getAllByRole("button", { name: /STC DM L10 on 2026-11-02: edit time/ })[0]!);
    await edit();
    let form = screen.getByRole("form", { name: "Set STC DM L10 day and time" });
    await userEvent.type(form.querySelector('input[type="time"]') as HTMLInputElement, "10:00");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: "stc-dm", weekday: 1, time: "10:00", minutes: 90 });
    await edit();
    form = screen.getByRole("form", { name: "Set STC DM L10 day and time" });
    await userEvent.click(within(form).getByRole("radio", { name: "Only this date (Mon, Nov 2)" }));
    await userEvent.click(within(form).getByRole("checkbox", { name: "Cancel the meeting on Mon, Nov 2" }));
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveOccurrence).toHaveBeenCalledWith({ key: "stc-dm", date: "2026-11-02", time: null, minutes: null, cancelled: true });
  });

  it("a date changed on its own says so on the day; without editing, the time is plain text", () => {
    render(<CalendarView month="2026-11" today="2026-11-02" view={v([{ ...DAY, startTime: "11:30", oneOff: true }])} meetings={[MEETING]} canEditSchedules save={vi.fn()} remove={vi.fn()} />);
    expect(screen.getAllByRole("button", { name: /edit time \(11:30 AM CT · 90 min\)/ })[0]!.textContent).toMatch(/this date/);
    cleanup();
    render(<CalendarView month="2026-11" today="2026-11-02" view={v([DAY])} meetings={[MEETING]} save={vi.fn()} remove={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /edit time/ })).toBeNull();
  });
});

/**
 * The owner, 27 Nov 2026, on the STC DM L10's panel ("Time not set", "Set it in the Leadership Hub"): "need an edit here
 * for the time not have to go inside the actual app pls so its easier and it just updates to alll". The time is edited in
 * the panel itself, on its Time row, and saved to the Leadership Hub (which every app reads).
 */
describe('Calendar: edit the time in the meeting panel (the owner, 27 Nov 2026: "need an edit here for the time")', () => {
  const STC = { key: "stc-dm", name: "STC DM L10", team: "STC District Managers", weekday: 1, startTime: null, minutes: 90, leader: "Robin Example", attendees: ["Robin Example", "Pat Sample"] };
  it('the Time row says "Time not set" with an edit right there; no link out to the Leadership Hub; "Every week" saves to the Hub', async () => {
    const saveSchedule = vi.fn(async () => ({ ok: true as const }));
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} meetings={[STC]} canEditSchedules saveSchedule={saveSchedule} save={vi.fn()} remove={vi.fn()} />);
    await userEvent.click(screen.getAllByRole("button", { name: "STC DM L10: details" })[0]!);
    const panel = screen.getByRole("region", { name: "STC DM L10 details" });
    const timeRow = within(panel).getByText("Time not set").closest("dd")!;
    expect(within(panel).queryByRole("link", { name: /Leadership Hub/ })).toBeNull();
    expect(within(panel).getByRole("link", { name: "Open the L10" })).toBeTruthy();
    await userEvent.click(within(timeRow as HTMLElement).getByRole("button", { name: "Edit time" }));
    const form = screen.getByRole("form", { name: "Set STC DM L10 day and time" });
    await userEvent.type(form.querySelector('input[type="time"]') as HTMLInputElement, "10:00");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: "stc-dm", weekday: 1, time: "10:00", minutes: 90 });
    // "to all that has this event" (the owner, 27 Nov 2026): this calendar reloads now; everyone else who has the meeting
    // sees the new time on their next load in any app (each reads it from the Leadership Hub) and is told there, except the
    // person who changed it (Leadership Hub: l10_meeting_time_edits_test.sql, l10_meeting_members_test.sql).
    expect(refresh).toHaveBeenCalled();
  });
});

/** The owner, 27 Nov 2026: "all admins and wren can see this and the creator but for others they wont see the name". */
describe("Calendar: a form entry without the employee's name", () => {
  it("shows the form and place; opening it says who can see the name and links nowhere", async () => {
    const hidden: CalendarEvent = { id: "sunny:hr-approval:h1", source: "ask-sunny", kind: "hr-approval", title: "With HR: Resignation/Exit Form · Example Salon", date: "2026-11-30", status: "upcoming", href: "https://app.test/calendar", nameHidden: true };
    render(<CalendarView month="2026-11" today="2026-11-30" view={view([hidden])} meetings={[]} save={vi.fn()} remove={vi.fn()} />);
    const day = screen.getByRole("region", { name: dayLabel("2026-11-30") });
    expect(within(day).queryByRole("link", { name: /Resignation/ })).toBeNull();
    await userEvent.click(within(day).getByRole("button", { name: "With HR: Resignation/Exit Form · Example Salon" }));
    expect(within(day).getByRole("note").textContent).toBe("Only admins, HR and the person who created this form can see who it is for.");
  });
});

describe("Calendar: a follow-up handed to someone else (the owner, 27 Nov 2026: \"assign Addy's follow-up to <DM>\")", () => {
  it("the owner's day panel says it is assigned to them; the creator's says who owns it", () => {
    const mine = fu(1, { date: "2026-11-30", title: "Addy Example · Coaching Form", ownedBy: "Tobin Marsh", yours: true });
    render(<CalendarView month="2026-11" today="2026-11-30" view={view([mine])} save={vi.fn()} remove={vi.fn()} />);
    expect(screen.getAllByText(/assigned to you/).length).toBeGreaterThan(0);
    cleanup();
    const theirs = fu(2, { date: "2026-11-30", title: "Addy Example · Coaching Form", ownedBy: "Tobin Marsh" });
    render(<CalendarView month="2026-11" today="2026-11-30" view={view([theirs])} save={vi.fn()} remove={vi.fn()} />);
    expect(screen.getAllByText(/owner: Tobin Marsh/).length).toBeGreaterThan(0);
  });
});

/**
 * The owner, 27 Nov 2026, on the SD L10s with no day set: "they should be able to edit and set time when they click on
 * that, either for a specific day or for all recurring". Saved through the Leadership Hub (l10_one_off_any_date_test.sql).
 */
describe('a meeting with no day: "either for a specific day or for all recurring" (the owner, 27 Nov 2026)', () => {
  const NO_DAY = { key: "stc-sd-one", name: "Example SD L10", team: null, weekday: null, startTime: null, minutes: 60, leader: "Lee Demo", attendees: ["Lee Demo"] };
  const open = async () => {
    await userEvent.click(within(screen.getByRole("region", { name: "No day set" })).getByRole("button", { name: "Example SD L10: details" }));
    await userEvent.click(screen.getByRole("button", { name: "Add day and time" }));
    return screen.getByRole("form", { name: "Set Example SD L10 day and time" });
  };
  it('"Only one date": pick the date and time; it saves that date only', async () => {
    const saveSchedule = vi.fn();
    const saveOccurrence = vi.fn(async () => ({ ok: true as const }));
    render(<CalendarView month="2026-11" today="2026-11-30" view={view([])} meetings={[NO_DAY]} canEditSchedules saveSchedule={saveSchedule} saveOccurrence={saveOccurrence} save={vi.fn()} remove={vi.fn()} />);
    const form = await open();
    expect(within(form).getByRole("radio", { name: "Every week" })).toHaveProperty("checked", true);
    await userEvent.click(within(form).getByRole("radio", { name: "Only one date" }));
    await userEvent.type(within(form).getByLabelText("Date"), "2026-12-03");
    await userEvent.type(form.querySelector('input[type="time"]') as HTMLInputElement, "14:00");
    expect(within(form).queryByRole("checkbox")).toBeNull();
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveOccurrence).toHaveBeenCalledWith({ key: "stc-sd-one", date: "2026-12-03", time: "14:00", minutes: 60, cancelled: false });
    expect(saveSchedule).not.toHaveBeenCalled();
  });
  it('"Every week": pick the weekday and time', async () => {
    const saveSchedule = vi.fn(async () => ({ ok: true as const }));
    render(<CalendarView month="2026-11" today="2026-11-30" view={view([])} meetings={[NO_DAY]} canEditSchedules saveSchedule={saveSchedule} saveOccurrence={vi.fn()} save={vi.fn()} remove={vi.fn()} />);
    const form = await open();
    await userEvent.selectOptions(within(form).getByRole("combobox"), "Thursday");
    await userEvent.type(form.querySelector('input[type="time"]') as HTMLInputElement, "15:00");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: "stc-sd-one", weekday: 4, time: "15:00", minutes: 60 });
  });
});

/** The owner, 27 Nov 2026: "can you also add holidays in the calendar in all apps pls US holiday". */
describe("Calendar: US holidays", () => {
  const XMAS: CalendarEvent = { id: "sunny:holiday:2026-12-25:christmas-day", source: "ask-sunny", kind: "holiday", title: "Christmas Day", date: "2026-12-25", href: "/calendar" };
  const EVE: CalendarEvent = { id: "sunny:holiday:2026-12-24:christmas-eve", source: "ask-sunny", kind: "holiday", title: "Christmas Eve (observance)", date: "2026-12-24", href: "/calendar" };
  it("shows them all day with their own Holidays chip; an entry is its name only, opening nothing", async () => {
    render(<CalendarView month="2026-12" today="2026-12-25" view={{ from: "2026-11-29", to: "2027-01-09", events: [XMAS, EVE], notes: [] }} meetings={[]} save={vi.fn()} remove={vi.fn()} />);
    const chip = screen.getByRole("button", { name: /Holidays/ });
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    const day = screen.getByRole("region", { name: dayLabel("2026-12-25") });
    expect(day.textContent).toMatch(/All day/);
    expect(day.textContent).toMatch(/Christmas Day/);
    expect(within(day).queryByRole("link")).toBeNull();
    await userEvent.click(chip);
    expect(screen.getByRole("region", { name: dayLabel("2026-12-25") }).textContent).not.toMatch(/Christmas Day/);
  });
});

/**
 * The owner, 27 Nov 2026, choosing "B": someone who does not attend a meeting sees it on the calendar by its name and day
 * (and time, if set) only; opening it says only "You are not an attendee of this meeting" — no attendees, no leader, no
 * edit controls, no link into its content. Invented people only.
 */
describe('Calendar: a meeting the manager does not attend (the owner, 27 Nov 2026: "B")', () => {
  const LEAD: CalendarEvent = { id: "hub:meeting:leadership:2026-11-30", source: "leadership-hub", kind: "meeting", title: "Leadership L10", date: "2026-11-30", startTime: "09:00", minutes: 90, href: "/meetings/leadership", meetingKey: "leadership", attending: false };
  it('shows by name and time; opening it says only "You are not an attendee of this meeting"', async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view([LEAD])} meetings={[]} canEditSchedules save={vi.fn()} remove={vi.fn()} />);
    const day = screen.getByRole("region", { name: dayLabel("2026-11-30") });
    expect(day.textContent).toMatch(/9:00 AM CT/);
    expect(within(day).queryByRole("button", { name: /edit time/ })).toBeNull();
    await userEvent.click(within(day).getByRole("button", { name: "Leadership L10: details" }));
    expect(screen.getByRole("alert", { name: "Not an attendee" }).textContent).toMatch(/^You are not an attendee of this meeting/);
    expect(screen.queryByRole("region", { name: /Leadership L10 details/ })).toBeNull();
  });
});

/**
 * The owner, 27 Nov 2026, on a busy day that read "+1 meeting · +1 follow-up · +1 approval": "when i click can i have a
 * small pop up or if i hover pls all apps". A day's events open in a small pop-up beside it. Invented people only.
 */
describe('Calendar: a day\'s pop-up ("when i click can i have a small pop up or if i hover")', () => {
  const MEETINGS = [{ key: "stc-dm", name: "STC DM L10", team: null, weekday: 1, startTime: "10:00", minutes: 90, leader: "Robin Example", attendees: ["Robin Example"] }];
  const popup = () => screen.getByRole("dialog", { name: "Monday, Nov 30: everything on this day" });

  it("clicking a busy day lists everything on it, including what the cell only counts (+2 follow-ups, +1 approval, +2 reminders)", async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} save={vi.fn()} remove={vi.fn()} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Monday, Nov 30: 7 events" }));
    const items = within(popup()).getAllByRole("listitem");
    expect(items).toHaveLength(7);
    expect(popup().textContent).toMatch(/Coaching Form 3/);
    expect(popup().textContent).toMatch(/With HR: Policy Review/);
    expect(popup().textContent).toMatch(/Prep huddle · from Casey Example/);
    expect(within(popup()).getByText("Overdue")).toBeTruthy();
    expect(within(popup()).getByRole("link", { name: "STC DM L10" }).getAttribute("href")).toBe("/meetings/stc-dm");
  });

  it("stays open until ✕, Escape, a click elsewhere or a second click on the day", async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} save={vi.fn()} remove={vi.fn()} />);
    const cell = screen.getByRole("button", { name: "Monday, Nov 30: 7 events" });
    await userEvent.click(cell);
    await userEvent.click(within(popup()).getByRole("button", { name: "Close day pop-up" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(cell);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(cell);
    await userEvent.click(screen.getByRole("heading", { name: "November 2026" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(cell);
    await userEvent.click(cell);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("hovering a day shows it after a moment and hides it when the pointer leaves; an empty day shows none", async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} save={vi.fn()} remove={vi.fn()} />);
    await userEvent.hover(screen.getByRole("button", { name: "Monday, Nov 30: 7 events" }));
    expect(await screen.findByRole("dialog", { name: "Monday, Nov 30: everything on this day" }, { timeout: PEEK_DELAY_MS * 4 })).toBeTruthy();
    await userEvent.unhover(screen.getByRole("button", { name: "Monday, Nov 30: 7 events" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.hover(screen.getByRole("button", { name: "Sunday, Nov 29: 0 events" }));
    await new Promise((r) => setTimeout(r, PEEK_DELAY_MS * 2));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a meeting in the pop-up opens its details and the pop-up closes", async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} meetings={MEETINGS} save={vi.fn()} remove={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Monday, Nov 30: 7 events" }));
    await userEvent.click(within(popup()).getByRole("button", { name: "STC DM L10: details" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("region", { name: "STC DM L10 details" })).toBeTruthy();
  });

  it("sits under the day, flips above it near the bottom, and never leaves the window", () => {
    const win = { width: 1000, height: 800 };
    const size = { width: 300, height: 200 };
    expect(placePopover({ top: 100, bottom: 200, left: 50, right: 190 }, size, win)).toEqual({ top: 204, left: 50 });
    expect(placePopover({ top: 600, bottom: 700, left: 50, right: 190 }, size, win)).toEqual({ top: 396, left: 50 });
    expect(placePopover({ top: 100, bottom: 200, left: 850, right: 990 }, size, win)).toEqual({ top: 204, left: 690 });
    expect(placePopover({ top: 10, bottom: 700, left: 50, right: 190 }, size, win)).toEqual({ top: 592, left: 50 });
  });
});
