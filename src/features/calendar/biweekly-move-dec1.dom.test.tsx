// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CalendarEvent } from "@/lib/calendar/types";
import type { MeetingDetails } from "@/lib/calendar/meeting-details";
import { CalendarView } from "./calendar-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("./actions", () => ({ saveReminderAction: vi.fn(), deleteReminderAction: vi.fn(), saveMeetingScheduleAction: vi.fn(), saveMeetingOccurrenceAction: vi.fn(), moveMeetingAction: vi.fn() }));

/**
 * A district manager, 1 Dec 2026: "I tried to get on Ask Sunny and change the time and date of my meetings to Bi-weekly.
 * I figured out how to add it to the calendar but I can't figure out how to change the date and time." On the Calendar:
 * move one date to another, and every 2 weeks once the Leadership Hub stores it. Invented people only.
 */
const SD: MeetingDetails = { key: "stc-sd-one", name: "Example SD L10", team: "STC Salon Directors", weekday: 2, startTime: "10:00", minutes: 60, leader: "Lee Demo", attendees: ["Lee Demo"] };
const DAY: CalendarEvent = { id: "hub:meeting:stc-sd-one:2026-12-08", source: "leadership-hub", kind: "meeting", title: "Example SD L10", date: "2026-12-08", startTime: "10:00", minutes: 60, href: "/meetings/stc-sd-one", meetingKey: "stc-sd-one" };
const v = (events: CalendarEvent[]) => ({ from: "2026-11-29", to: "2027-01-09", events, notes: [] });

afterEach(() => cleanup());

const openEditor = async () => {
  await userEvent.click(screen.getAllByRole("button", { name: /Example SD L10 on 2026-12-08: edit time/ })[0]!);
  return screen.getByRole("form", { name: "Set Example SD L10 day and time" });
};

describe('"I can\'t figure out how to change the date and time" (1 Dec 2026)', () => {
  it("moves Tue, Dec 8 to Thu, Dec 10 at 1:00 PM", async () => {
    const moveMeeting = vi.fn().mockResolvedValue({ ok: true });
    render(<CalendarView month="2026-12" today="2026-12-02" view={v([DAY])} meetings={[SD]} canEditSchedules saveSchedule={vi.fn()} saveOccurrence={vi.fn()} moveMeeting={moveMeeting} save={vi.fn()} remove={vi.fn()} />);
    const form = await openEditor();
    await userEvent.click(within(form).getByRole("radio", { name: "Move Tue, Dec 8 to another date" }));
    await userEvent.type(within(form).getByLabelText("New date"), "2026-12-10");
    const time = within(form).getByLabelText("Start time (Central)");
    await userEvent.clear(time);
    await userEvent.type(time, "13:00");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(moveMeeting).toHaveBeenCalledWith({ key: "stc-sd-one", from: "2026-12-08", to: "2026-12-10", time: "13:00", minutes: 60 });
  });

  it("tells the person when the new date saved but the old one could not be taken off", async () => {
    const moveMeeting = vi.fn().mockResolvedValue({ ok: false, reason: "partial" });
    render(<CalendarView month="2026-12" today="2026-12-02" view={v([DAY])} meetings={[SD]} canEditSchedules saveSchedule={vi.fn()} saveOccurrence={vi.fn()} moveMeeting={moveMeeting} save={vi.fn()} remove={vi.fn()} />);
    const form = await openEditor();
    await userEvent.click(within(form).getByRole("radio", { name: "Move Tue, Dec 8 to another date" }));
    await userEvent.type(within(form).getByLabelText("New date"), "2026-12-10");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect((await within(form).findByRole("alert")).textContent).toBe("It is now on Thu, Dec 10, but Tue, Dec 8 could not be taken off. Open Tue, Dec 8 and cancel it there.");
  });
});

describe('"change the time and date of my meetings to Bi-weekly" (1 Dec 2026)', () => {
  it("sets every 2 weeks, from a Tuesday it is held on", async () => {
    const saveSchedule = vi.fn().mockResolvedValue({ ok: true });
    render(<CalendarView month="2026-12" today="2026-12-02" view={v([DAY])} meetings={[{ ...SD, everyWeeks: 1 }]} canEditSchedules saveSchedule={saveSchedule} saveOccurrence={vi.fn()} moveMeeting={vi.fn()} save={vi.fn()} remove={vi.fn()} />);
    const form = await openEditor();
    await userEvent.selectOptions(within(form).getByLabelText("Repeats"), "Every 2 weeks (bi-weekly)");
    // Opened from Tue, Dec 8: that date is offered as the start of the pattern.
    expect((within(form).getByLabelText("A date it is held on") as HTMLInputElement).value).toBe("2026-12-08");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60, everyWeeks: 2, firstDate: "2026-12-08" });
  });

  it("refuses a start date that is not on the meeting's day", async () => {
    const saveSchedule = vi.fn();
    render(<CalendarView month="2026-12" today="2026-12-02" view={v([DAY])} meetings={[{ ...SD, everyWeeks: 1 }]} canEditSchedules saveSchedule={saveSchedule} saveOccurrence={vi.fn()} moveMeeting={vi.fn()} save={vi.fn()} remove={vi.fn()} />);
    const form = await openEditor();
    await userEvent.selectOptions(within(form).getByLabelText("Repeats"), "Every 2 weeks (bi-weekly)");
    const first = within(form).getByLabelText("A date it is held on");
    await userEvent.clear(first);
    await userEvent.type(first, "2026-12-09");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(within(form).getByRole("alert").textContent).toBe("That date is not a Tuesday.");
    expect(saveSchedule).not.toHaveBeenCalled();
  });

  it("is not offered until the Leadership Hub can store it (it would be saved as every week)", async () => {
    const saveSchedule = vi.fn().mockResolvedValue({ ok: true });
    render(<CalendarView month="2026-12" today="2026-12-02" view={v([DAY])} meetings={[SD]} canEditSchedules saveSchedule={saveSchedule} saveOccurrence={vi.fn()} moveMeeting={vi.fn()} save={vi.fn()} remove={vi.fn()} />);
    const form = await openEditor();
    expect(within(form).queryByLabelText("Repeats")).toBeNull();
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60 });
  });
});
