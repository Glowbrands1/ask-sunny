# L10 every 2 weeks: the Leadership Hub side (1 Dec 2026)

Built in Glowbrands1/leadership-hub#154 (migration `20261226120000_l10_every_two_weeks.sql`). This note is the contract
the Ask apps rely on.

A district manager, 1 Dec 2026: "I tried to get on Ask Sunny and change the time and date of my meetings to
Bi-weekly. I figured out how to add it to the calendar but I can't figure out how to change the date and time."

Ask Sunny and Ask Bubbles now have:

- **Edit time on the meeting's own tab** (the Calendar's form, in the header). Works today.
- **Move one date to another date** on the Calendar and the tab. Works today: it is two `set-meeting-occurrence`
  saves, which the Hub already accepts for any date (new date first, then the old date cancelled or cleared).
- **Every 2 weeks.** This is built in both apps but stays **hidden until the Hub supports it**. The Hub stores the
  schedule and works out every meeting date, so it has to make the change. An app that sent `everyWeeks: 2` to
  today's Hub would get it saved as every week, without being told.

## The partner API change (`/api/partner/l10`)

### `meeting-schedules`: send two more fields on every meeting

| field        | type                     | meaning                                                         |
|--------------|--------------------------|-----------------------------------------------------------------|
| `everyWeeks` | `1 \| 2`                 | 1 = every week, 2 = every other week. **Always send it** once the Hub supports it. That is how the apps know to offer "Every 2 weeks". |
| `firstDate`  | `"YYYY-MM-DD" \| null`   | With `everyWeeks: 2`, one date the meeting is held on (on its weekday). The weeks alternate from there. |

### `set-meeting-schedule`: accept the same two fields

```json
{ "key": "stc-sd-one", "weekday": 2, "time": "10:00", "minutes": 60, "everyWeeks": 2, "firstDate": "2026-12-08" }
```

- If `everyWeeks` is missing, the Hub keeps what is stored (older app versions send nothing new, and never turn a
  bi-weekly meeting back into a weekly one). If such a save moves the weekday, the first date moves to the same week.
- With `everyWeeks: 2`, `firstDate` is required and must fall on `weekday`. Otherwise answer `{ ok: false, reason: "invalid" }`.
- Tell the attendees, as for any schedule change ("now every other Tuesday at 10:00 AM CT").

### `calendar`: list only the meeting weeks

For `everyWeeks: 2`, a date is listed when it falls on the weekday **and** a whole even number of weeks from
`firstDate` (before or after it). One-off times, cancellations and moved dates (`set-meeting-occurrence`) work as
they do now. The apps use the same rule (`isUsualDate` in `src/lib/calendar/meeting-details.ts`) to decide
whether moving a date should cancel it or clear it.

### Database

Add `every_weeks smallint not null default 1 check (every_weeks in (1, 2))` and `first_date date null` to the
meeting schedule. The auto-save job that saves a recap when nobody pressed End should skip the off weeks.

The Hub's own calendar and meeting page should show "Every other Tuesday" and offer the same choice.

## Once the Hub ships it

Nothing to deploy in either app. When `meeting-schedules` starts sending `everyWeeks`, "Repeats: Every 2 weeks
(bi-weekly)" appears in the time form, the headers say "Every other Tuesday at …", and the AI's
`read_meeting_details` reports `repeats: "every 2 weeks"`.
