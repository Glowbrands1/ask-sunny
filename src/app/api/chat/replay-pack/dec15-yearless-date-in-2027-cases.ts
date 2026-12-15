import { expect, vi } from "vitest";

import { KEARNEY, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * Pau, 15 Dec 2026 (port from Ask Bubbles): "we are approaching 2027, im concerned when they type in 2027, it would
 * still reference as 2026" — "like if they dont type a year on 2027" — "it might take 2026 still thats what im saying".
 * The card's date is the year the manager typed, and a month and day alone is placed by today, never pinned to 2026
 * (YEARLESS_NEAREST_YEAR_ENABLED, default on; `forms/yearless-year.ts`, `agent-loop/dates.ts` monthDayToIso). The model
 * here passes no incident_date, so the day comes from the code's own reading of the manager's words. Invented person.
 */
const NAME = "Odalys Frayne";
const ODALYS: DirectoryRow = { id: "e-odalys-frayne", firstName: "Odalys", lastName: "Frayne", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };

function standIn(said: string) {
  return loopStandIn((view: LoopView): LoopDecision => {
    const proposed = lastResult(view, "propose_form");
    const base = { template_key: "dpoa", employee_id: ODALYS.id, policy: "Attendance", what_happened: said, warning_level: "verbal", level_evidence: evidenceFrom(view, "verbal CA") };
    if (!proposed) return { tool: "propose_form", input: base };
    if (proposed.reason_code === "incident_date_not_passed" && typeof proposed.incident_date_stated === "string" && view.results.filter((r) => r.tool === "propose_form").length < 2) {
      return { tool: "propose_form", input: { ...base, incident_date: proposed.incident_date_stated } };
    }
    return { text: `Here is the Corrective Action Form for ${NAME}.` };
  });
}

async function cardDate(t: ReplayContext, now: string, said: string): Promise<string | null | undefined> {
  vi.setSystemTime(new Date(now));
  t.directory([ODALYS]);
  t.as("salon_director", KEARNEY);
  t.loopModel!(standIn(said));
  const thread = t.thread();
  const reply = await thread.say(said);
  expect(thread.proposal, `no CA card:\n${reply.content}`).toMatchObject({ templateKey: "dpoa" });
  return thread.proposal?.formDate;
}

export const DEC15_YEARLESS_DATE_IN_2027_CASES: ReplayCase[] = [
  {
    id: "dec15-no-year-typed-in-2027-is-2027",
    title: `"verbal CA for ${NAME}, late on 3/5" on 6 Mar 2027: the card is dated 3/5/2027, not 2026`,
    report: "Pau, 15 Dec 2026: \"like if they dont type a year on 2027\" — \"it might take 2026 still thats what im saying\"",
    status: "fixed",
    fixFlags: ["YEARLESS_NEAREST_YEAR_ENABLED"],
    async run(t) {
      if (!t.loopOn?.()) return;
      expect(await cardDate(t, "2027-03-06T16:00:00Z", `verbal CA for ${NAME}, late on 3/5`)).toBe("2027-03-05");
    },
  },
  {
    id: "dec15-december-day-typed-in-january-is-last-december",
    title: `"verbal CA for ${NAME}, late on 12/28" on 4 Jan 2027: the card is dated 12/28/2026, the December just gone`,
    report: "Pau, 15 Dec 2026: \"we are approaching 2027\"",
    status: "fixed",
    fixFlags: ["YEARLESS_NEAREST_YEAR_ENABLED"],
    async run(t) {
      if (!t.loopOn?.()) return;
      expect(await cardDate(t, "2027-01-04T16:00:00Z", `verbal CA for ${NAME}, late on 12/28`)).toBe("2026-12-28");
    },
  },
  {
    id: "dec15-typed-2027-is-never-2026",
    title: `"verbal CA for ${NAME}, late on 1/5/2027" on 6 Jan 2027: the card keeps 2027 as typed`,
    report: "Pau, 15 Dec 2026: \"im concerned when they type in 2027, it would still reference as 2026\"",
    status: "fixed",
    fixFlags: ["YEARLESS_NEAREST_YEAR_ENABLED"],
    async run(t) {
      if (!t.loopOn?.()) return;
      expect(await cardDate(t, "2027-01-06T16:00:00Z", `verbal CA for ${NAME}, late on 1/5/2027`)).toBe("2027-01-05");
      // Read in December 2026 (a day ahead, so the card waits), it is still never January 2026.
      expect(await cardDate(t, "2026-12-15T16:00:00Z", `verbal CA for ${NAME}, late on 1/5/2027`)).not.toBe("2026-01-05");
    },
  },
];
