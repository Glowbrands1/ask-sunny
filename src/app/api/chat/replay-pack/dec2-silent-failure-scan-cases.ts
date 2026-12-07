import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, firstMatch, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * THE 2 DEC 2026 SILENT-FAILURE SCAN: TWO REAL CORRECTIVE ACTION CHATS
 * ============================================================================
 *
 * The managers' words, verbatim except the person (invented: Odalys Brennick).
 *
 *   A. "… she has the JBA Poicy manual signed 1/26/26 and Holiday grab and go kits coaching signed 11/24/26 on file for
 *      coaching": the saved draft's Date was 1/26/2026. A day a prior action was SIGNED is not the day of this form.
 *      (A later turn of the second chat dated a card 11/18, the day of another signed coaching.)
 *   B. "Make a CA For …" / "she underperformed in november …" / "no payroll deduct": the next reply asked "Payroll deduct
 *      and warning level aren't set; tell me if they apply."
 */

const ODALYS: DirectoryRow = {
  id: "e-dec2-odalys-brennick",
  firstName: "Odalys",
  lastName: "Brennick",
  preferredFirstName: null,
  employmentStatus: "active",
  salonIds: ["loc-0309"],
  positionName: "Tanning Consultant",
};

/** The invented person of this file (a function: the registry reads exported arrays as cases). */
export function dec2SilentFailureScanPeople(): readonly DirectoryRow[] {
  return [ODALYS];
}

const NAME = "Odalys Brennick";
const A1 =
  "make a verbal  CA for TC Odalys Brennick at Omaha Center for  under performance for the month of november Odalys completed 120 tans and failed to met company average in UPTA SPA % club close % and average club she has the JBA Poicy manual signed 1/26/26 and Holiday grab and go kits coaching signed 11/24/26 on file for coaching";
const SIGNED_DAYS = ["2026-01-26", "2026-11-24", "2026-11-18"];

function start(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-12-02T15:12:00Z"));
  t.directory([...STAFF, ODALYS]);
  t.as("salon_director", KEARNEY);
  return t.thread();
}

/** The model as the reading found it: no incident date of its own, the whole message as what happened. */
function noDateStandIn(view: LoopView): LoopDecision {
  if (!lastResult(view, "find_staff")) return { tool: "find_staff", input: { name: NAME } };
  if (!lastResult(view, "propose_form")) {
    return {
      tool: "propose_form",
      input: { template_key: "dpoa", employee_id: firstMatch(view)?.employee_id, what_happened: A1, warning_level: "verbal", level_evidence: evidenceFrom(view, "make a verbal CA") },
    };
  }
  return { text: `Here is the Corrective Action Form for ${NAME}.` };
}

/** The model naming the signed day as the incident's (the other way the date got there). */
function signedDayStandIn(view: LoopView): LoopDecision {
  if (!lastResult(view, "find_staff")) return { tool: "find_staff", input: { name: NAME } };
  if (!lastResult(view, "propose_form")) {
    return {
      tool: "propose_form",
      input: { template_key: "dpoa", employee_id: firstMatch(view)?.employee_id, what_happened: A1, incident_date: "2026-01-26", warning_level: "verbal", level_evidence: evidenceFrom(view, "make a verbal CA") },
    };
  }
  return { text: `Here is the Corrective Action Form for ${NAME}.` };
}

const REPORT = "Silent-failure scan, 2 Dec 2026 (conv 2 Dec ~15:12Z): the saved CA's Date was 1/26/2026, the day a policy manual was signed";

export const DEC2_SILENT_FAILURE_SCAN_CASES: ReplayCase[] = [
  {
    id: "dec2-signed-day-is-not-the-form-date-no-date-from-model",
    title: '"… manual signed 1/26/26 and … coaching signed 11/24/26 on file": the form is not dated a signed day',
    report: REPORT,
    // Changed on purpose (3 Dec 2026): its flag is on in production (production-flags.json), so it holds with production's flags. Was open.
    status: "fixed",
    fixFlags: ["SIGNED_DAY_NOT_FORM_DATE_ENABLED"],
    async run(t) {
      const thread = start(t);
      t.loopModel?.(loopStandIn(noDateStandIn));
      const reply = await thread.say(A1);
      expect(thread.proposal, `no CA card:\n${reply.content}`).toMatchObject({ templateKey: "dpoa", employeeName: NAME });
      expect(SIGNED_DAYS, `the card is dated a day a prior action was signed: ${thread.proposal?.formDate}`).not.toContain(thread.proposal?.formDate);
      const id = await thread.create();
      const row = t.forms().find((form) => form.id === id);
      expect(SIGNED_DAYS, `the created form is dated a signed day: ${row?.form_date}`).not.toContain(row?.form_date);
    },
  },
  {
    id: "dec2-signed-day-is-not-the-form-date-model-names-it",
    title: '"… manual signed 1/26/26 …": a model that names the signed day as the incident date does not date the form with it',
    report: REPORT,
    // Changed on purpose (3 Dec 2026): its flag is on in production (production-flags.json), so it holds with production's flags. Was open.
    status: "fixed",
    fixFlags: ["SIGNED_DAY_NOT_FORM_DATE_ENABLED"],
    async run(t) {
      const thread = start(t);
      t.loopModel?.(loopStandIn(signedDayStandIn));
      const reply = await thread.say(A1);
      expect(thread.proposal, `no CA card:\n${reply.content}`).toMatchObject({ templateKey: "dpoa", employeeName: NAME });
      expect(SIGNED_DAYS, `the card is dated a day a prior action was signed: ${thread.proposal?.formDate}`).not.toContain(thread.proposal?.formDate);
    },
  },
  {
    id: "dec2-no-payroll-deduct-is-the-answer",
    title: '"no payroll deduct" after the card asked: the next reply does not ask about payroll again',
    report: 'Silent-failure scan, 2 Dec 2026: "no payroll deduct" was answered with "Payroll deduct and warning level aren\'t set; tell me if they apply."',
    // The code's side holds: given the model's answer and its evidence, the card takes it. The live model did not pass it
    // (the first of the two chats re-asked), which is the rules book's and QA's to measure, not a case here. A control.
    status: "fixed",
    async run(t) {
      vi.setSystemTime(new Date("2026-12-02T15:20:00Z"));
      t.directory([...STAFF, ODALYS]);
      t.as("salon_director", KEARNEY);
      const standIn = loopStandIn((view): LoopDecision => {
        const said = [...view.turns].reverse().find((turn) => turn.role === "user")?.text ?? "";
        if (!lastResult(view, "find_staff")) return { tool: "find_staff", input: { name: NAME } };
        if (!lastResult(view, "propose_form")) {
          const answeredPayroll = /no payroll deduct/i.test(said);
          return {
            tool: "propose_form",
            input: {
              template_key: "dpoa",
              employee_id: firstMatch(view)?.employee_id,
              what_happened: "In November, Odalys underperformed in UPTA, Spa %, Club Close % and Average Club.",
              ...(answeredPayroll ? { payroll_deduct: "no", payroll_evidence: evidenceFrom(view, "no payroll deduct") } : {}),
            },
          };
        }
        return { text: `Here is the Corrective Action Form for ${NAME}.` };
      });
      t.loopModel?.(standIn);
      const thread = t.thread();
      await thread.say(`Make a CA For ${NAME}`);
      await thread.say("she underperformed in november  in UPTA SPA % club close % and average club");
      const reply = await thread.say("no payroll deduct");
      expect(thread.proposal, "the card does not say payroll is not applicable").toMatchObject({ payrollDeduct: "no" });
      expect(reply.content, `the reply asks about payroll again:\n${reply.content}`).not.toMatch(/payroll deduct[^.\n]*(?:aren'?t|isn'?t|not) set|payroll deduct applicable\?/i);
    },
  },
];
