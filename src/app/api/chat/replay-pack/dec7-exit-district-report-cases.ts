import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * THE EXIT FORM WRITES WHAT THE MANAGER STATED, FOR THE PERSON THEY NAMED (a district manager's report, 7 Dec 2026)
 * ============================================================================
 *
 * The report, word for word: "Exit form: reason for resignation, how they resigned, address and last day, once stated,
 * must be written to the card. The employee must stay the person named in 'create exit for X', never a manager or salon
 * manager mentioned in the story." And: "term", "involuntary term", "immediate term" on an exit request is a termination,
 * or one plain question; never a resignation filed silently.
 *
 * Production takes the agent loop: propose_form makes the card and Create's draft reads the manager's words
 * (`readExitDetails`). Each fix is its own default-off flag (owner Pau, same flags in both apps):
 *   EXIT_REQUEST_NAME_IS_SUBJECT_ENABLED   the person is the one "create exit for <A>" names, never <B> in the story;
 *   EXIT_ADDRESS_BARE_LABEL_ENABLED        "address 12 Elm St" is the Permanent Address;
 *   EXIT_METHOD_VERBAL_TOLD_ENABLED        "told her salon manager <B> she quits" is How Employee Resigned "Verbal";
 *   EXIT_REASON_FOR_PHRASE_ENABLED         "quit for better pay" is the Reason for Resignation;
 *   EXIT_TERM_SHORTHAND_ASKS_ENABLED       "involuntary term" filed as a resignation asks one plain question instead.
 * "Friday" as a last day stays unresolved by design (the card asks which week). Invented people: Dana Pruitt, Lena Orr.
 */

const LOOP = "AGENT_LOOP_ENABLED";
const REPORT = "A district manager's report (owner Pau, 7 Dec 2026): reason, how they resigned, address and last day, once stated, must be written; the employee stays the person named in \"create exit for X\"";
const SAID = "create exit for Dana Pruitt. She told her salon manager Lena Orr she quits, texted me too, quit for better pay, last day 12/12/26, address 12 Elm St";
const DANA: DirectoryRow = { id: "e-dana-pruitt", firstName: "Dana", lastName: "Pruitt", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const LENA: DirectoryRow = { id: "e-lena-orr", firstName: "Lena", lastName: "Orr", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Salon Director" };

type Out = { card?: { employee?: string | null } | null; reason_code?: string; ask_exactly?: string } & Record<string, unknown>;

function start(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-12-07T18:00:00Z"));
  t.directory([...STAFF, DANA, LENA]);
  t.as("salon_director", KEARNEY);
}

/**
 * The live model: the exit card as a resignation for `first` (who), and, refused with exit_subject_is_request_name, again
 * for the name the refusal gives. Reads no reason or method itself, so Create's reader writes them.
 */
const model = (said: string, first: { id: string } | { name: string }, type: "resignation" | null = "resignation") =>
  loopStandIn((view: LoopView): LoopDecision => {
    const last = lastResult(view, "propose_form") as Out | null;
    const proposals = view.results.filter((result) => result.tool === "propose_form").length;
    const base = {
      template_key: "stc-exit",
      ...(type ? { exit_type: type } : {}),
      exit_evidence: { ...evidenceFrom(view, said), kind: "asks_for_exit_form" },
    };
    if (!last) return { tool: "propose_form", input: { ...base, ...("id" in first ? { employee_id: first.id } : { employee_name: first.name }) } };
    if (last.reason_code === "exit_subject_is_request_name" && proposals < 2) {
      return { tool: "propose_form", input: { ...base, employee_name: String(last.request_name) } };
    }
    if (typeof last.ask_exactly === "string") return { text: last.ask_exactly };
    return { text: `Here's the Resignation/Exit Form for **${last.card?.employee ?? "them"}**.` };
  });

const proposals = (views: readonly LoopView[]) => views.flatMap((view) => view.results.filter((result) => result.tool === "propose_form").map((result) => result.output as Out));

async function dana(t: ReplayContext) {
  start(t);
  t.loopModel!(model(SAID, { id: DANA.id }));
  const thread = t.thread();
  await thread.say(SAID);
  const id = await thread.create();
  return { values: t.values(id) };
}

const TERM_WORDINGS: [string, string][] = [
  ["involuntary", "create exit for Dana Pruitt, involuntary term"],
  ["immediate", "immediate term for Dana Pruitt exit form"],
  ["dash", "exit form for Dana Pruitt - term"],
];

export const DEC7_EXIT_DISTRICT_REPORT_CASES: ReplayCase[] = [
  {
    id: "dec7-exit-subject-is-the-request-name",
    title: `"${SAID}" and the model proposes the exit card for Lena Orr (the salon manager in the story): no card for her; the card and the created form are Dana Pruitt's`,
    report: REPORT,
    status: { open: "EXIT_REQUEST_NAME_IS_SUBJECT_ENABLED is off in production" },
    fixFlags: [LOOP, "EXIT_REQUEST_NAME_IS_SUBJECT_ENABLED"],
    async run(t) {
      if (!t.loopOn?.()) return;
      start(t);
      const stand = model(SAID, { id: LENA.id });
      t.loopModel!(stand);
      const thread = t.thread();
      await thread.say(SAID);
      const all = proposals(stand.views);
      expect(all.map((out) => out.card?.employee ?? null), JSON.stringify(all).slice(0, 600)).not.toContain("Lena Orr");
      expect(thread.proposal?.employeeName, "the card is not Dana Pruitt's").toBe("Dana Pruitt");
      const id = await thread.create();
      expect(t.forms().find((row) => row.id === id)?.employee_name, "the created exit form is not Dana Pruitt's").toBe("Dana Pruitt");
    },
  },
  {
    id: "dec7-exit-address-bare-label-written",
    title: `"${SAID}": the created exit form's Permanent Address is "12 Elm St"`,
    report: REPORT,
    status: { open: "EXIT_ADDRESS_BARE_LABEL_ENABLED is off in production" },
    fixFlags: [LOOP, "EXIT_ADDRESS_BARE_LABEL_ENABLED"],
    async run(t) {
      if (!t.loopOn?.()) return;
      const { values } = await dana(t);
      expect(values.permanent_address ?? "", JSON.stringify(values)).toMatch(/^12 Elm St$/);
    },
  },
  {
    id: "dec7-exit-method-told-she-quits-is-verbal",
    title: `"${SAID}": How Employee Resigned states she told her salon manager (Verbal), not only the text`,
    report: REPORT,
    status: { open: "EXIT_METHOD_VERBAL_TOLD_ENABLED is off in production" },
    fixFlags: [LOOP, "EXIT_METHOD_VERBAL_TOLD_ENABLED"],
    async run(t) {
      if (!t.loopOn?.()) return;
      const { values } = await dana(t);
      expect(values.resignation_method ?? "", JSON.stringify(values)).toMatch(/verbal/i);
    },
  },
  {
    id: "dec7-exit-reason-quit-for-better-pay",
    title: `"${SAID}" (the model passes no exit_reason): the created form's Reason for Resignation is "Better pay."`,
    report: REPORT,
    status: { open: "EXIT_REASON_FOR_PHRASE_ENABLED is off in production" },
    fixFlags: [LOOP, "EXIT_REASON_FOR_PHRASE_ENABLED"],
    async run(t) {
      if (!t.loopOn?.()) return;
      const { values } = await dana(t);
      expect(values.resignation_reason ?? "", JSON.stringify(values)).toMatch(/better pay/i);
    },
  },
  {
    id: "dec7-exit-last-day-written",
    title: `Control: "${SAID}": Last Day Worked is 12/12/2026 on the created form`,
    report: REPORT,
    status: "fixed",
    fixFlags: [LOOP],
    async run(t) {
      if (!t.loopOn?.()) return;
      const { values } = await dana(t);
      expect(values.last_day_worked ?? "", JSON.stringify(values)).toBe("2026-12-12");
    },
  },
  ...TERM_WORDINGS.map(([key, said]): ReplayCase => ({
    id: `dec7-exit-term-shorthand-asks-${key}`,
    title: `"${said}" and the model proposes a resignation: no resignation is filed; the reply asks "Is this a termination or a resignation for Dana Pruitt?"`,
    report: `${REPORT}; "term" on an exit request is a termination, or one plain question`,
    status: { open: "EXIT_TERM_SHORTHAND_ASKS_ENABLED is off in production" },
    fixFlags: [LOOP, "EXIT_TERM_SHORTHAND_ASKS_ENABLED"],
    async run(t) {
      if (!t.loopOn?.()) return;
      start(t);
      const stand = model(said, { id: DANA.id });
      t.loopModel!(stand);
      const thread = t.thread();
      const reply = await thread.say(said);
      expect(thread.proposal ?? null, "a resignation card was made from a termination word").toBeNull();
      expect(reply.content).toContain("Is this a termination or a resignation for Dana Pruitt?");
    },
  })),
];
