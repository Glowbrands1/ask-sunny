import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, headingWith, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * LATEST_INCIDENT_DATE — SEVERAL DATES ARE NEVER A QUESTION (owner, 29 Nov 2026)
 * ============================================================================
 *
 * QA's silent-failure scan, 29 Nov: "coaching for <P> for closing duties on 11/24 and being late on 11/7 11/12", then
 * "this is seperate", was asked "which one date?" again; another manager gave two late dates plus "today" and was asked
 * "Which date goes on this form?". The owner chose to keep the incident's date on the form (24 Nov: "Keep date, list
 * all") and stop asking: with LATEST_INCIDENT_DATE_ENABLED the card is dated with the latest date given ("today"
 * counts), the reply says so once (dated_latest), and the rules book never asks. The same-incident check still compares
 * that date with the forms on file. Every person is invented.
 */
const FLAG = "LATEST_INCIDENT_DATE_ENABLED";
const REPORT = `QA's silent-failure scan, 29 Nov 2026: "coaching for <P> for closing duties on 11/24 and being late on 11/7 11/12" was asked "which one date?"; owner, 29 Nov: keep the incident's date, never ask; invented person`;
const ODESSA: DirectoryRow = { id: "e-odessa-pellham", firstName: "Odessa", lastName: "Pellham", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };

type Facts = { dated_latest?: { date?: string; say_exactly?: string }; dated_chosen?: { say_exactly?: string }; same_day_on_file?: unknown };
type Result = { card?: unknown; reason_code?: string; ask_exactly?: string; facts?: Facts } | null;
const proposeResults = (views: readonly LoopView[]) =>
  views.flatMap((view) => view.results.filter((result) => result.tool === "propose_form")).map((result) => result.output as Result);

function setUp(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-11-29T16:00:00Z"));
  t.directory([...STAFF, ODESSA]);
  t.as("salon_director", KEARNEY);
}

const propose = (view: LoopView, input: Record<string, unknown>): LoopDecision => ({
  tool: "propose_form",
  input: { employee_id: ODESSA.id, person_evidence: evidenceFrom(view, "odessa pellham"), policy: headingWith(view, /attendance/i), ...input },
});

/** One request, one card: what the card is dated, and what the model was told to say. */
async function oneTurn(t: ReplayContext, said: string, input: (view: LoopView) => Record<string, unknown>) {
  setUp(t);
  const model = loopStandIn((view): LoopDecision => {
    const result = lastResult(view, "propose_form") as Result;
    if (result?.card) return { text: "Here's the form for **Odessa Pellham**." };
    if (result) return { text: result.ask_exactly ?? `refused: ${result.reason_code}` };
    return propose(view, input(view));
  });
  t.loopModel!(model);
  const thread = t.thread();
  const reply = await thread.say(said);
  return { model, thread, reply };
}

function expectDatedLatest(model: { views: readonly LoopView[] }, proposal: unknown, iso: string, reply?: string) {
  expect(proposal, "no card").toBeTruthy();
  expect((proposal as { formDate?: string | null }).formDate ?? null, `the card is not dated ${iso}, the latest date the manager gave`).toBe(iso);
  /*
   * Live check (29 Nov 2026): a real model may read one of the dates as the named incident and pass it itself
   * ("Dated 11/24/2026 (when it happened)"), so no dated_latest is sent; the date and the stated line are what count.
   */
  const latest = proposeResults(model.views).at(-1)?.facts?.dated_latest;
  if (process.env.AGENT_LOOP_LIVE === "1" && !latest) expect(reply ?? "", "the reply does not say the card's date").toMatch(/Dated /);
  else expect(latest?.say_exactly, "propose_form does not give the line that says which date the card took").toMatch(/the latest date you gave/);
  expect(reply ?? "", "the reply asks which date").not.toMatch(/which (?:date|one|day)\b/i);
  expect(model.views[0]!.system, "the rules book still tells the model to ask which date goes on the form").not.toMatch(/Which date goes on the form\?\" \(each date/);
}

export const NOV29_LATEST_INCIDENT_DATE_CASES: ReplayCase[] = [
  {
    id: "nov29-latest-date-closing-and-late",
    title: `"coaching for <P> for closing duties on 11/24 and being late on 11/7 11/12" — dated 11/24, the latest, and never asked`,
    report: REPORT,
    // On in production since 30 Nov 2026 (owner: "Yes both"); it was { open: "the card has no date and the reply asks \"Which date goes on the form?\"" }.
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      const { model, thread, reply } = await oneTurn(t, "coaching for odessa pellham for closing duties on 11/24 and being late on 11/7 11/12", () => ({
        template_key: "coaching",
        topic: "closing duties and lateness",
        what_happened: "Odessa did not complete closing duties on 11/24 and was late on 11/7 and 11/12.",
      }));
      expectDatedLatest(model, thread.proposal, "2026-11-24", reply.content);
    },
  },
  {
    id: "nov29-latest-date-late-and-today",
    title: `"coaching form for <P> being late to her shift on 11/7 and 11/12, today she arrived at 10:06" — dated today`,
    report: REPORT,
    // On in production since 30 Nov 2026 (owner: "Yes both"); it was { open: "the card has no date and the reply asks \"Which date goes on the form?\"" }.
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      const { model, thread, reply } = await oneTurn(t, "create a coaching form for odessa pellham being late to her shift on 11/7 and 11/12, today she arrived at 10:06", () => ({
        template_key: "coaching",
        topic: "lateness",
        what_happened: "Odessa was late to her shift on 11/7 and 11/12. Today she arrived at 10:06.",
      }));
      expectDatedLatest(model, thread.proposal, "2026-11-29", reply.content);
    },
  },
  {
    id: "nov29-latest-date-ca-four-dates",
    title: `"written CA for <P>, late on 11/7, 11/12, 11/20 and today" — dated today, never asked`,
    report: REPORT,
    // On in production since 30 Nov 2026 (owner: "Yes both"); it was { open: "the card has no date and the reply asks \"Which date goes on the form?\"" }.
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      const { model, thread, reply } = await oneTurn(t, "written CA for odessa pellham, late on 11/7, 11/12, 11/20 and today. no payroll deduct", (view) => ({
        template_key: "dpoa",
        warning_level: "written",
        level_evidence: evidenceFrom(view, "written"),
        what_happened: "Odessa was late on 11/7, 11/12, 11/20 and today.",
        payroll_deduct: "no",
        payroll_evidence: evidenceFrom(view, "no payroll deduct"),
      }));
      expectDatedLatest(model, thread.proposal, "2026-11-29", reply.content);
    },
  },
  {
    id: "nov29-latest-date-control-manager-picks",
    title: `control: several dates and the model passes the one the account says — that date stands, no dated_latest`,
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      const { model, thread } = await oneTurn(t, "CA for odessa pellham for the no call no show on 11/7. she was also late 11/12", () => ({
        template_key: "dpoa",
        what_happened: "Odessa did not call or show for her shift on 11/7. She was also late on 11/12.",
        incident_date: "2026-11-07",
      }));
      expect((thread.proposal as { formDate?: string | null } | null)?.formDate ?? null, "the date the account names is lost").toBe("2026-11-07");
      expect(proposeResults(model.views).some((result) => result?.facts?.dated_latest !== undefined), "a chosen date is said to be the latest").toBe(false);
      // Live check (29 Nov 2026): the reply offered one other date and dropped the rest; the line now names every one.
      if (process.env[FLAG] === "true") expect(proposeResults(model.views).at(-1)?.facts?.dated_chosen?.say_exactly, "the reply is not given a line offering the other date").toBe("Dated 11/07/2026 (when it happened); say if you want 11/12/2026.");
    },
  },
  {
    id: "nov29-latest-date-control-same-incident-still-asked",
    title: `control: the latest date (11/18) already has a Corrective Action on file — the same-incident question is still asked`,
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      if (process.env[FLAG] !== "true") return;
      (t.forms() as Record<string, unknown>[]).push({
        id: "ca-odessa-1118", ...t.templateIds!("dpoa"), variant_key: null, employee_role: null, location_id: KEARNEY.primaryAreaId, location_name: "NE Kearney",
        created_by: "another-manager", created_by_role: "salon_director", source: "ask_sunny", status: "finalized", follow_up_date: null, archived_at: null,
        revises_instance_id: null, template_key: "dpoa", template_name: "Corrective Action Form", employee_name: "Odessa Pellham", form_date: "2026-11-18",
        created_at: "2026-11-18T15:00:00Z", updated_at: "2026-11-18T15:00:00Z", finalized_at: "2026-11-18T15:00:00Z",
      });
      const { reply } = await oneTurn(t, "CA for odessa pellham, late on 11/10 and 11/18", () => ({
        template_key: "dpoa",
        what_happened: "Odessa was late on 11/10 and 11/18.",
      }));
      expect(reply.content, "a second Corrective Action for 11/18 was put up with no word of the one on file").toMatch(/already has|separate incident/i);
    },
  },
];
