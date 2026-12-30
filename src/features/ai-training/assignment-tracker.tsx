"use client";

import { Fragment, useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, ClipboardCheck } from "lucide-react";

import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/feedback";
import { ScrollTable } from "@/components/ui/layout";
import {
  HALF_STATUS_LABEL,
  boxOf,
  currentSummary,
  extensionText,
  formatDay,
  gridGroups,
  peopleOn,
  periodKey,
  periodLabel,
  personTotals,
  statusOf,
  sentDays,
  submissionCount,
  toReview,
  trackerBoxes,
  unmatchedSubmitters,
  type AssignmentPeriod,
  type AssignmentPerson,
  type AssignmentTracker,
  type Boxes,
  type Cadence,
  type HalfStatus,
} from "@/lib/ai-training/assignments";
import { cn } from "@/lib/utils/cn";

/**
 * AI TRAINING -> ASSIGNMENTS (Pau, 23 Nov 2026): the AI assignment tracker, in the app's own look. Shown only to the
 * tracker's named people (the page decides).
 *
 * READ-ONLY HERE (29 Dec 2026). The list is the Leadership Hub's, and it is changed only there, where every change is
 * confirmed and kept in a history (AI Training reviewer: "Prevent accidental changes with a confirmation and a change history").
 */

const HUB = "Leadership Hub";
/** Months shown at once; older ones are a click away. */
const VISIBLE_MONTHS: Record<Cadence, number> = { half: 6, week: 3 };

const TONE: Record<HalfStatus, BadgeTone> = {
  done: "ready",
  done_late: "ready",
  extended: "primary",
  submitted: "processing",
  submitted_late: "processing",
  due: "attention",
  missing: "failed",
  upcoming: "outline",
  not_started: "outline",
};

/** Green done, red missing (Pau, 30 Dec 2026), as in the Hub. The words and the tick still say it without the colour. */
const COLOR: Partial<Record<HalfStatus, string>> = {
  done: "border-[#14532d]/20 bg-[#d5edd3] text-[#14532d]",
  done_late: "border-[#14532d]/20 bg-[#d5edd3] text-[#14532d]",
  missing: "border-[#8a1c1c]/25 bg-[#f9d5d2] text-[#8a1c1c]",
};

export function AssignmentTrackerPanel({ tracker, today }: { tracker: AssignmentTracker; today: string }) {
  const boxes = useMemo(() => trackerBoxes(tracker), [tracker]);
  if (!tracker.people.length) {
    return <EmptyState icon={<ClipboardCheck />} title="No one is on the tracker yet" description={`Names are added in the ${HUB}.`} />;
  }
  const weekly = peopleOn(tracker.people, "week").length > 0;
  return (
    <div className="space-y-6">
      <Summary tracker={tracker} today={today} cadence="half" />
      {weekly ? <Summary tracker={tracker} today={today} cadence="week" /> : null}
      <Grid tracker={tracker} boxes={boxes} today={today} cadence="half" />
      {weekly ? <Grid tracker={tracker} boxes={boxes} today={today} cadence="week" /> : null}
    </div>
  );
}

/* ---------------- this half, this week ---------------- */

function Summary({ tracker, today, cadence }: { tracker: AssignmentTracker; today: string; cadence: Cadence }) {
  const now = currentSummary(tracker, today, cadence);
  if (!now.counted) return null;
  const pct = Math.round((now.done.length / now.counted) * 100);
  const names = (people: AssignmentPerson[], tone: BadgeTone) => (
    <div className="flex flex-wrap gap-2">
      {people.map((p) => (
        <Badge key={p.id} tone={tone} size="md">
          {p.name}
        </Badge>
      ))}
    </div>
  );

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start gap-x-10 gap-y-5">
        <div className="min-w-[180px]">
          <p className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">{cadence === "week" ? `Weekly people · ${now.label}` : `This half · ${now.label}`}</p>
          <p className="mt-2 text-3xl font-semibold text-foreground tabular-nums">
            {now.done.length}
            <span className="ml-1.5 text-sm font-normal text-muted-foreground">of {now.counted} done</span>
          </p>
          <Progress value={pct} label={`${pct}% done`} className="mt-3 w-44 max-w-full" />
        </div>
        <div className="min-w-[220px] flex-1 space-y-4">
          <div>
            <p className="mb-2 text-[13px] font-medium text-foreground">Still to do{now.due.length ? ` (${now.due.length})` : ""}</p>
            {now.due.length ? names(now.due, "attention") : <Badge tone="ready" size="md">{now.submitted.length ? "Everyone else has sent theirs or has more time" : "Everyone is done or has more time"}</Badge>}
          </div>
          {now.submitted.length ? (
            <div>
              <p className="mb-2 text-[13px] font-medium text-foreground">
                Submitted, waiting for approval ({now.submitted.length})
                <span className="font-normal text-muted-foreground"> · approving it in AI Training marks it done</span>
              </p>
              {names(now.submitted, "processing")}
            </div>
          ) : null}
          {now.extended.length ? (
            <div>
              <p className="mb-2 text-[13px] font-medium text-foreground">More time ({now.extended.length})</p>
              {names(now.extended, "primary")}
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

/* ---------------- the grids ---------------- */

function Grid({ tracker, boxes, today, cadence }: { tracker: AssignmentTracker; boxes: Boxes; today: string; cadence: Cadence }) {
  const [skip, setSkip] = useState(0);
  const all = gridGroups(today, cadence);
  const size = VISIBLE_MONTHS[cadence];
  const groups = all.slice(skip, skip + size);
  const people = peopleOn(tracker.people, cadence);
  const unmatched = useMemo(() => (cadence === "half" ? unmatchedSubmitters(tracker) : []), [tracker, cadence]);
  const columns = 5 + groups.reduce((n, g) => n + g.columns.length, 0);
  const word = cadence === "week" ? "week" : "half";
  const title = cadence === "week" ? "Weekly grid" : "Monthly grid";

  return (
    <Card className="p-5 sm:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">{title}</h2>
          <p className="max-w-3xl text-[13px] text-muted-foreground">
            {cadence === "week" ? "One assignment a week, Monday to Sunday. " : "Two assignments a month, whatever lesson each person is on. "}
            Submitted and approved work fills in by itself, from this app, its sibling app and the {HUB}, and fills a missed {word} first. This is the {HUB}&apos;s list: to change a box, a name or the period work counts for, use AI Training there.
          </p>
        </div>
        {all.length > size ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" disabled={skip === 0} onClick={() => setSkip(Math.max(0, skip - size))}>
              <ChevronLeft aria-hidden /> Newer
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={skip + size >= all.length} onClick={() => setSkip(skip + size)}>
              Older <ChevronRight aria-hidden />
            </Button>
          </div>
        ) : null}
      </div>
      {tracker.unreachable?.length ? (
        <p role="status" className="text-[13px] text-status-attention">
          Could not read submissions from {tracker.unreachable.join(" or ")} just now, so work sent there may not show yet.
        </p>
      ) : null}

      <ScrollTable className="mt-2">
        <table aria-label={title} className="w-full text-center text-[12.5px] tabular-nums">
          <thead className="bg-surface-muted text-[11px] tracking-wide text-muted-foreground uppercase">
            <tr>
              <th scope="col" rowSpan={2} className="sticky left-0 z-10 min-w-[160px] bg-surface-muted px-3 py-2 text-left font-semibold">Name</th>
              {["Done", "Missing", "Late", "Extended"].map((h) => (
                <th key={h} scope="col" rowSpan={2} className="px-3 py-2 font-semibold">{h}</th>
              ))}
              {groups.map((g) => (
                <th key={g.key} scope="colgroup" colSpan={g.columns.length} className={cn("border-l border-border px-3 pt-2 font-semibold whitespace-nowrap text-foreground", g.current && "bg-accent-soft")}>
                  {g.label}
                </th>
              ))}
            </tr>
            <tr>
              {groups.map((g) =>
                g.columns.map((c, i) => (
                  <th key={periodKey(c.period)} scope="col" className={cn("px-3 pb-2 font-normal whitespace-nowrap normal-case", i === 0 && "border-l border-border", g.current && "bg-accent-soft")}>{c.label}</th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {people.length === 0 ? (
              <tr>
                <td colSpan={columns} className="px-3 py-8 text-muted-foreground">No one to track yet.</td>
              </tr>
            ) : null}
            {people.map((person, i) => {
              const totals = personTotals(person, boxes, today);
              const heading = person.group && person.group !== (people[i - 1]?.group ?? null);
              return (
                <Fragment key={person.id}>
                  {heading ? (
                    <tr>
                      <td colSpan={columns} className="border-t border-border bg-surface-muted px-3 py-1.5 text-left text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                        {person.group}
                      </td>
                    </tr>
                  ) : null}
                  <tr className="border-t border-border">
                    <th scope="row" className="sticky left-0 z-10 bg-surface px-3 py-2 text-left text-[13px] font-medium text-foreground">{person.name}</th>
                    <td className="px-3 py-2 font-semibold text-foreground">{totals.done}</td>
                    <td className={cn("px-3 py-2", totals.missing ? "font-semibold text-status-failed" : "text-muted-foreground")}>{totals.missing}</td>
                    <td className={cn("px-3 py-2", totals.late ? "font-semibold text-foreground" : "text-muted-foreground")}>{totals.late}</td>
                    <td className={cn("px-3 py-2", totals.extended ? "font-semibold text-foreground" : "text-muted-foreground")}>{totals.extended}</td>
                    {groups.map((g) =>
                      g.columns.map((c, n) => (
                        <td key={periodKey(c.period)} className={cn("px-1.5 py-1.5 align-top", n === 0 && "border-l border-border", g.current && "bg-accent-soft/40")}>
                          <GridBox person={person} period={c.period} boxes={boxes} today={today} />
                        </td>
                      )),
                    )}
                  </tr>
                </Fragment>
              );
            })}
            {people.length ? (
              <tr className="border-t border-border bg-surface-muted">
                <th scope="row" colSpan={5} className="px-3 py-2 text-left text-[12.5px] font-medium text-muted-foreground">Submissions in each {word}</th>
                {groups.map((g) =>
                  g.columns.map((c, n) => (
                    <td key={periodKey(c.period)} className={cn("px-3 py-2 font-semibold text-foreground", n === 0 && "border-l border-border")}>{submissionCount(people, c.period, boxes)}</td>
                  )),
                )}
              </tr>
            ) : null}
          </tbody>
        </table>
      </ScrollTable>

      {cadence === "half" ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] text-muted-foreground">
          <span className="flex items-center gap-1.5"><Badge tone="ready" className={COLOR.done}><Check aria-hidden className="size-3" />Done</Badge> submission approved, or marked by hand</span>
          <span className="flex items-center gap-1.5"><Badge tone="ready" className={COLOR.done_late}><Check aria-hidden className="size-3" />Done, late</Badge> approved, sent after the due date</span>
          <span className="flex items-center gap-1.5"><Badge tone="processing">Submitted</Badge> sent, waiting for approval</span>
          <span className="flex items-center gap-1.5"><Badge tone="attention">Due</Badge> not sent yet</span>
          <span className="flex items-center gap-1.5"><Badge tone="primary">More time</Badge> has a new due date</span>
          <span className="flex items-center gap-1.5"><Badge tone="failed" className={COLOR.missing}>Missing</Badge> due date passed, nothing sent</span>
        </div>
      ) : null}
      {unmatched.length ? (
        <p className="mt-3 text-[12.5px] text-muted-foreground">
          Submitted, but not matched to a name on the roster (someone new is added when the tracker is next opened in the {HUB}):{" "}
          {unmatched.map((u) => `${u.name} (${u.app})`).join(", ")}.
        </p>
      ) : null}
    </Card>
  );
}

const shortDay = (day: string) => formatDay(day).replace(/, \d+$/, "");

function GridBox({ person, period, boxes, today }: { person: AssignmentPerson; period: AssignmentPeriod; boxes: Boxes; today: string }) {
  const status = statusOf(person, period, boxes, today);
  if (status === "not_started") return <span className="text-muted-foreground" title="Before their start date">–</span>;
  if (status === "upcoming") return <Badge tone="outline" className="w-full min-w-[76px] justify-center border-dashed">–</Badge>;
  const box = boxOf(boxes, person, period);
  const sent = sentDays(box);
  const isDone = status === "done" || status === "done_late";
  const waiting = isDone ? toReview(box) : 0;
  const count = box.submissions.length;
  const notes = [
    sent.length > 0 && `sent ${sent.map(shortDay).join(", ")}`,
    status === "extended" && box.extension?.dueOn && `new due date ${shortDay(box.extension.dueOn)}`,
    status !== "extended" && box.extension && "had more time",
    count > 0 && `${count} ${count === 1 ? "submission" : "submissions"}`,
    waiting > 0 && `${waiting} to review`,
  ].filter((n): n is string => !!n);
  return (
    <div
      role="img"
      aria-label={`${person.name}, ${periodLabel(period)}: ${[HALF_STATUS_LABEL[status], ...notes].join("; ")}`}
      title={box.extension ? `More time: ${extensionText(box.extension)}` : undefined}
    >
      <Badge tone={TONE[status]} className={cn("w-full min-w-[76px] justify-center", COLOR[status])}>
        {isDone ? <Check aria-hidden className="size-3" /> : null}
        {HALF_STATUS_LABEL[status]}
      </Badge>
      {notes.map((n) => (
        <span key={n} className="mt-0.5 block mx-auto max-w-[130px] text-[11px] leading-tight text-balance text-muted-foreground first-letter:uppercase">{n}</span>
      ))}
    </div>
  );
}
