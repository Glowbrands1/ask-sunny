import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, headingWith, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * FORM_DATE_IS_TODAY WITH MANY DATES — THE AI NEVER ASKS WHICH DATE (Pau, 29 Nov 2026)
 * ============================================================================
 *
 * Pau, answering QA's silent-failure scan of 29 Nov: "Yes form is today, make sure ai not get confuse whe manager
 * mention alot of dates". With FORM_DATE_IS_TODAY_ENABLED the card was already dated today, but the rules book still
 * told the model to ask "You mentioned more than one date (…). Which date goes on the form?" and propose_form still
 * sent dates_given, the fact that asks it. The scan's chats did exactly that ("coaching for <P> for closing duties on
 * 11/24 and being late on 11/7 11/12" got "which one date?"). Now, with the flag on, the book has one rule (the form is
 * dated today, every date stays in what happened, never ask) and propose_form sends form_dated_today with the line to
 * say, never dates_given. Every person is invented.
 */
const FLAG = "FORM_DATE_IS_TODAY_ENABLED";
const REPORT = `Pau, 29 Nov 2026: "Yes form is today, make sure ai not get confuse whe manager mention alot of dates" (QA's silent-failure scan, 29 Nov: "coaching for <P> for closing duties on 11/24 and being late on 11/7 11/12" was asked "which one date?"); invented person`;
const ODESSA: DirectoryRow = { id: "e-odessa-pellham", firstName: "Odessa", lastName: "Pellham", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };

const CLOSING_AND_LATE = "coaching for odessa pellham for closing duties on 11/24 and being late on 11/7 11/12";
const LATE_AND_TODAY = "create a coaching form for odessa pellham being late to her shift on 11/7 and 11/12, today she arrived at 10:06";
const CA_MANY = "written CA for odessa pellham, late on 11/7, 11/12, 11/20 and today. no payroll deduct";

type Facts = { dates_given?: unknown; dated_today?: unknown; form_dated_today?: { say_exactly?: string; incident_dates?: string[] } };
const proposeFacts = (views: readonly LoopView[]) =>
  views.flatMap((view) => view.results.filter((result) => result.tool === "propose_form")).map((result) => ((result.output as { facts?: Facts } | null)?.facts ?? {}) as Facts);

function setUp(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-11-29T16:00:00Z"));
  t.directory([...STAFF, ODESSA]);
  t.as("salon_director", KEARNEY);
}

function expectDatedToday(views: readonly LoopView[], proposal: unknown) {
  expect(proposal, "no card").toBeTruthy();
  expect((proposal as { formDate?: string | null }).formDate ?? null, "the card is dated an incident's day, not the day it is written").toBeNull();
  const facts = proposeFacts(views);
  expect(facts.length, "propose_form never ran").toBeGreaterThan(0);
  expect(facts.some((fact) => fact.dates_given !== undefined), "propose_form still sends dates_given, the fact that asks \"Which date goes on the form?\"").toBe(false);
  expect(facts.at(-1)?.form_dated_today?.say_exactly, "propose_form does not tell the model the form is dated today").toMatch(/dated today/);
  expect(views[0]!.system, "the rules book still tells the model to ask which date goes on the form").not.toMatch(/Which date goes on the form/);
}

export const NOV29_FORM_DATE_TODAY_MANY_DATES_CASES: ReplayCase[] = [
  {
    id: "nov29-form-date-today-closing-and-late-dates",
    title: `"coaching for <P> for closing duties on 11/24 and being late on 11/7 11/12" — dated today, no "which date?"`,
    report: REPORT,
    status: { open: "the rules book and propose_form's dates_given still ask \"Which date goes on the form?\"" },
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      setUp(t);
      const model = loopStandIn((view): LoopDecision => {
        if (lastResult(view, "propose_form")) return { text: "Here's the Coaching Form for **Odessa Pellham**." };
        return {
          tool: "propose_form",
          input: {
            template_key: "coaching",
            employee_id: ODESSA.id,
            person_evidence: evidenceFrom(view, "odessa pellham"),
            topic: "closing duties and lateness",
            what_happened: "Odessa did not complete closing duties on 11/24 and was late on 11/7 and 11/12.",
            policy: headingWith(view, /attendance/i),
          },
        };
      });
      t.loopModel!(model);
      const thread = t.thread();
      await thread.say(CLOSING_AND_LATE);
      expectDatedToday(model.views, thread.proposal);
    },
  },
  {
    id: "nov29-form-date-today-late-and-today",
    title: `"coaching form for <P> being late to her shift on 11/7 and 11/12, today she arrived at 10:06" — dated today, no "which date?"`,
    report: REPORT,
    status: { open: "the rules book and propose_form's dates_given still ask \"Which date goes on the form?\"" },
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      setUp(t);
      const model = loopStandIn((view): LoopDecision => {
        if (lastResult(view, "propose_form")) return { text: "Here's the Coaching Form for **Odessa Pellham**." };
        return {
          tool: "propose_form",
          input: {
            template_key: "coaching",
            employee_id: ODESSA.id,
            person_evidence: evidenceFrom(view, "odessa pellham"),
            topic: "lateness",
            what_happened: "Odessa was late to her shift on 11/7 and 11/12. Today she arrived at 10:06.",
            policy: headingWith(view, /attendance/i),
          },
        };
      });
      t.loopModel!(model);
      const thread = t.thread();
      await thread.say(LATE_AND_TODAY);
      expectDatedToday(model.views, thread.proposal);
      expect(proposeFacts(model.views).at(-1)?.form_dated_today?.incident_dates, "the dates the manager gave are not kept for the account").toEqual(expect.arrayContaining(["11/7", "11/12"]));
    },
  },
  {
    id: "nov29-form-date-today-corrective-action-four-dates",
    title: `"written CA for <P>, late on 11/7, 11/12, 11/20 and today" — dated today, no "which date?"`,
    report: REPORT,
    status: { open: "the rules book and propose_form's dates_given still ask \"Which date goes on the form?\"" },
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      setUp(t);
      const model = loopStandIn((view): LoopDecision => {
        if (lastResult(view, "propose_form")) return { text: "Here's the Corrective Action Form for **Odessa Pellham**." };
        return {
          tool: "propose_form",
          input: {
            template_key: "dpoa",
            employee_id: ODESSA.id,
            person_evidence: evidenceFrom(view, "odessa pellham"),
            warning_level: "written",
            level_evidence: evidenceFrom(view, "written"),
            what_happened: "Odessa was late on 11/7, 11/12, 11/20 and today.",
            policy: headingWith(view, /attendance/i),
            payroll_deduct: "no",
            payroll_evidence: evidenceFrom(view, "no payroll deduct"),
          },
        };
      });
      t.loopModel!(model);
      const thread = t.thread();
      await thread.say(CA_MANY);
      expectDatedToday(model.views, thread.proposal);
    },
  },
  {
    id: "nov29-form-date-today-control-date-it",
    title: `control: "date it 11/20" still dates the form 11/20 with FORM_DATE_IS_TODAY on`,
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      if (process.env[FLAG] !== "true") return;
      setUp(t);
      const model = loopStandIn((view): LoopDecision => {
        if (lastResult(view, "propose_form")) return { text: "Here's the Corrective Action Form for **Odessa Pellham**." };
        return {
          tool: "propose_form",
          input: {
            template_key: "dpoa",
            employee_id: ODESSA.id,
            person_evidence: evidenceFrom(view, "odessa pellham"),
            what_happened: "Odessa was late on 11/7 and 11/12.",
            policy: headingWith(view, /attendance/i),
            incident_date: "2026-11-20",
          },
        };
      });
      t.loopModel!(model);
      const thread = t.thread();
      await thread.say("CA for odessa pellham, late on 11/7 and 11/12, date it 11/20");
      expect((thread.proposal as { formDate?: string | null } | null)?.formDate ?? null, "the date the manager gave the form is lost").toBe("2026-11-20");
      expect(proposeFacts(model.views).some((fact) => fact.form_dated_today !== undefined), "a form the manager dated is said to be dated today").toBe(false);
    },
  },
];
