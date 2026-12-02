// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Roster } from "@/features/l10/lib/config";
import type { LoadedMeeting, MeetingInfo } from "@/features/l10/lib/types";
import type { MeetingDetails } from "@/lib/calendar/meeting-details";
import type { EndFn } from "./_components/Conclude";
import { MeetingView } from "./MeetingView";
import type { SaveFn } from "./useMeetingSync";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }), usePathname: () => "/meetings/stc-sd-one", useSearchParams: () => new URLSearchParams() }));
vi.mock("canvas-confetti", () => ({ default: vi.fn() }));
const { saveSchedule } = vi.hoisted(() => ({ saveSchedule: vi.fn() }));
vi.mock("@/features/calendar/actions", () => ({ saveReminderAction: vi.fn(), deleteReminderAction: vi.fn(), saveMeetingScheduleAction: saveSchedule, saveMeetingOccurrenceAction: vi.fn(), moveMeetingAction: vi.fn() }));

/**
 * A district manager, 1 Dec 2026, on their SD L10's own tab (its header said "Weekly · 60 min" and nothing could be
 * changed there): "I figured out how to add it to the calendar but I can't figure out how to change the date and time."
 * The tab now has Edit time, the Calendar's own form. Invented people only.
 */
const info: MeetingInfo = { key: "stc-sd-one", name: "Example SD L10", team: "STC Salon Directors", cadence: "Weekly · 60 min", description: "" };
const roster: Roster = { members: [{ first: "Lee", name: "Lee Demo", role: "" }], leader: "Lee Demo" };
const loaded: LoadedMeeting = { version: 1, updatedAt: null, doc: {} };
const SCHEDULE: MeetingDetails = { key: "stc-sd-one", name: "Example SD L10", team: "STC Salon Directors", weekday: 2, startTime: "10:00", minutes: 60, leader: "Lee Demo", attendees: ["Lee Demo"], everyWeeks: 1 };

const renderView = (schedule: MeetingDetails | null, canEditSchedule = true) =>
  render(
    <MeetingView
      info={info}
      initial={loaded}
      save={vi.fn() as unknown as SaveFn}
      end={vi.fn() as unknown as EndFn}
      viewer={{ id: "hub-user-1", label: "lee@example.test", name: "Lee" }}
      roster={roster}
      hubMeetingUrl="https://hub.example.test/meetings/stc-sd-one"
      pollMs={0}
      debounceMs={0}
      today="2026-12-02"
      dateLabel="Wed, Dec 2"
      schedule={schedule}
      canEditSchedule={canEditSchedule}
    />,
  );

afterEach(() => cleanup());

describe('the meeting tab: "I can\'t figure out how to change the date and time" (1 Dec 2026)', () => {
  it("has Edit time, which saves every 2 weeks from the tab itself", async () => {
    saveSchedule.mockResolvedValue({ ok: true });
    renderView(SCHEDULE);
    await userEvent.click(screen.getByRole("button", { name: "Edit time" }));
    const form = screen.getByRole("form", { name: "Set Example SD L10 day and time" });
    await userEvent.selectOptions(within(form).getByLabelText("Repeats"), "Every 2 weeks (bi-weekly)");
    await userEvent.type(within(form).getByLabelText("A date it is held on"), "2026-12-08");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60, everyWeeks: 2, firstDate: "2026-12-08" });
    expect(refresh).toHaveBeenCalled();
  });

  it("the header says the Hub's schedule, every other week included, not the fixed cadence words", () => {
    renderView({ ...SCHEDULE, everyWeeks: 2, firstDate: "2026-12-08" });
    expect(document.body.textContent).toContain("Every other Tuesday at 10:00 AM CT · 60 min");
    expect(document.body.textContent).not.toContain("Weekly · 60 min");
  });

  it("without the schedule (Hub not read) or a verified sign-in, there is no button", () => {
    renderView(null);
    expect(screen.queryByRole("button", { name: "Edit time" })).toBeNull();
    cleanup();
    renderView(SCHEDULE, false);
    expect(screen.queryByRole("button", { name: "Edit time" })).toBeNull();
  });
});
