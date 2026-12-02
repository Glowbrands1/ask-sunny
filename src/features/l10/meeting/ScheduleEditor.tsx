"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { MeetingPanel } from "@/features/calendar/calendar-view";
import { moveMeetingAction, saveMeetingOccurrenceAction, saveMeetingScheduleAction } from "@/features/calendar/actions";
import type { MeetingDetails } from "@/lib/calendar/meeting-details";

/**
 * "Edit time" on the meeting's own tab (a district manager, 1 Dec 2026: "I tried to get on Ask Sunny and change the time
 * and date of my meetings to Bi-weekly. I figured out how to add it to the calendar but I can't figure out how to change
 * the date and time."). The Calendar's own panel and form, so both places save the same way: to the Leadership Hub, which
 * checks who may and tells the other attendees.
 */
export function ScheduleEditor({ schedule, canEdit, actions = { saveSchedule: saveMeetingScheduleAction, saveOccurrence: saveMeetingOccurrenceAction, move: moveMeetingAction } }: {
  schedule: MeetingDetails;
  canEdit: boolean;
  actions?: Pick<React.ComponentProps<typeof MeetingPanel>, "saveSchedule" | "saveOccurrence" | "move">;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!canEdit) return null;
  return (
    <div className="mt-1 print:hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="rounded-md border border-border-strong px-2 py-0.5 text-xs font-semibold"
      >
        {schedule.weekday === null ? "Set day and time" : "Edit time"}
      </button>
      {open ? (
        <div className="mt-2 max-w-2xl">
          <MeetingPanel
            meeting={schedule}
            canEdit
            startEditing
            {...actions}
            onSaved={() => {
              setOpen(false);
              router.refresh();
            }}
            onClose={() => setOpen(false)}
          />
        </div>
      ) : null}
    </div>
  );
}
