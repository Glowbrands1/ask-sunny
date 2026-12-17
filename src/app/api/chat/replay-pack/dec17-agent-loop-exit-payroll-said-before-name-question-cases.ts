import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * A CONFIRMED SPELLING NAMES THIS PERSON (today's scan, a Training Salon Director's exit chat, 16–17 Dec 2026)
 * ============================================================================
 *
 * The manager's first message: "I need an exit form for <P'>. Last day worked 12/13/2026. Verbal notice given Dec 2 to
 * Training Salon Director <D>. … <P> is eligable for rehire when she is back. No payroll deducation." <P'> is one letter
 * off <P>'s surname; <D> is the manager herself, on the staff list. Sunny asked "Did you mean <P>?", she said "Yes", Sunny
 * asked resigned or terminated, she said "terminated due to not approved transfer." The card then said: "Payroll deduct
 * isn't set on the card — can you confirm "no payroll deduct" again so I can add it?", with no last day and no rehire
 * line. Create saved no payroll answer; she set payroll No on the form herself.
 *
 * Cause: the first message names <D> (a roster person) and names <P> only by the confirmed spelling, so it was read as
 * <D>'s turn: dropped from the request, its payroll quote refused (payroll_evidence: other_person), and request_evidence
 * citing it refused (request_evidence_other_person). The fix (CONFIRMED_SPELLING_IS_THIS_PERSON_ENABLED, default off): a
 * spelling the manager confirmed in this chat's own Did-you-mean names <P>, as a recorded name correction does.
 *
 * The manager's words are kept, typos included; the people are invented (the pack's roster: <P> Rowan Kestrel typed
 * "Rowan Kestral", <D> Juno Paxton). The resignation type is ticked by Create here, as the production log shows it was
 * (statedFacts held resignation_type); the box was blank later after the manager's own edit of the form.
 */

const FLAG = "CONFIRMED_SPELLING_IS_THIS_PERSON_ENABLED";
const REPORT = "Today's scan (17 Dec 2026): \"No payroll deducation.\" in the first message, then \"Payroll deduct isn't set on the card — can you confirm \"no payroll deduct\" again so I can add it?\"";
const T1 = "I need an exit form for Rowan Kestral. Last day worked 12/13/2026. Verbal notice given Dec 2 to Training Salon Director Juno Paxton. Transfer was approved, but was not scheduled at Manhattan due to management switch. Due to Rowan being back in Lawrence Janurary 17th she will be gone for over 30 days. Rowan is eligable for rehire when she is back. No payroll deducation.";
const T2 = "Yes";
const T3 = "terminated due to not approved transfer.";
const ASK_TYPE = "Thanks — confirmed as **Rowan Kestrel**.\n\nDid **Rowan Kestrel** resign, or was Rowan Kestrel terminated? I can start the Resignation/Exit Form or a Corrective Action Form with Termination.";

type CardOut = { card?: { payroll_deduct?: string | null; reads_back?: string[] } | null; facts?: { unset?: string[] }; reason_code?: string; payroll_evidence?: string; ask_exactly?: string } | null;

const managerTurns = (view: LoopView) => view.turns.filter((turn) => turn.role === "user").length;

/**
 * The model's turns as production ran them: the card for the typed name (the server asks Did you mean), the
 * resigned-or-terminated question, then the termination card. `payroll`: the model passes the first message's payroll
 * answer with its quote, or leaves it to the exit form's own reader. A refused request_evidence is retried without it.
 */
function exitModel(payroll: boolean) {
  return loopStandIn((view): LoopDecision => {
    const turn = managerTurns(view);
    const results = view.results.filter((result) => result.tool === "propose_form");
    const card = lastResult(view, "propose_form") as CardOut;
    const third = {
      template_key: "stc-exit", employee_id: "e-4", exit_type: "termination",
      exit_evidence: { ...evidenceFrom(view, "terminated due to not approved transfer"), kind: "asks_for_exit_form" },
      ...(payroll ? { payroll_deduct: "no", payroll_evidence: evidenceFrom(view, "No payroll deducation.", 2) } : {}),
    };
    if (turn === 1) {
      if (card) return { text: card.ask_exactly ?? "Here's the card." };
      return { tool: "propose_form", input: { template_key: "stc-exit", employee_name: "Rowan Kestral", person_evidence: evidenceFrom(view, "Rowan Kestral"), exit_evidence: { ...evidenceFrom(view, "I need an exit form for Rowan Kestral"), kind: "asks_for_exit_form" } } };
    }
    if (turn === 2) return { text: ASK_TYPE };
    if (!card) return { tool: "propose_form", input: { ...third, request_evidence: [evidenceFrom(view, "I need an exit form for Rowan Kestral", 2)] } };
    if (!card.card && results.length < 2) return { tool: "propose_form", input: third };
    return { text: "Here's the Resignation/Exit Form for **Rowan Kestrel**." };
  });
}

async function veronicasChat(t: ReplayContext, payroll: boolean) {
  /* 17 Dec 2026, 1:28 AM Manila (16 Dec, 11:28 AM Central). */
  vi.setSystemTime(new Date("2026-12-16T17:28:00Z"));
  t.directory([...STAFF]);
  t.as("salon_director", KEARNEY);
  const model = exitModel(payroll);
  t.loopModel!(model);
  const thread = t.thread();
  const ask = await thread.say(T1);
  expect(ask.content).toMatch(/Did you mean \*\*Rowan Kestrel\*\*\?/);
  await thread.say(T2);
  await thread.say(T3);
  const out = model.views.flatMap((view) => view.results).filter((result) => result.tool === "propose_form").at(-1)?.output as CardOut;
  return { thread, out };
}

async function holds(t: ReplayContext, payroll: boolean) {
  if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
  const { thread, out } = await veronicasChat(t, payroll);
  const shown = JSON.stringify(out);
  expect(out?.card?.payroll_deduct, `the card lost "No payroll deducation.":\n${shown}`).toBe("no");
  expect(out?.facts?.unset ?? [], "the card asks for payroll again").not.toContain("payroll_deduct");
  expect((out?.card?.reads_back ?? []).join("\n"), "the first message's last day and rehire answer are not on the card").toMatch(/Last Day Worked:\*\* December 13, 2026[\s\S]*eligible for rehire\?\*\* Yes/);
  expect(thread.proposal?.employeeName).toBe("Rowan Kestrel");
  const id = await thread.create();
  const checked = t.checked(id);
  const saved = JSON.stringify({ values: t.values(id), checked });
  expect(checked.payroll_deduction_applicable ?? [], `Create did not save payroll No:\n${saved}`).toEqual(["no"]);
  expect(checked.eligible_for_rehire ?? [], `Create did not save rehire Yes:\n${saved}`).toEqual(["yes"]);
  expect(checked.resignation_type ?? [], `Create did not tick the termination type:\n${saved}`).toContain("immediate_involuntary_separation");
}

export const DEC17_AGENT_LOOP_EXIT_PAYROLL_SAID_BEFORE_NAME_QUESTION_CASES: ReplayCase[] = [
  {
    id: "dec17-exit-payroll-said-before-did-you-mean",
    title: "\"…Training Salon Director <D>… No payroll deducation.\" → Did you mean → \"Yes\" → \"terminated due to not approved transfer.\": the card keeps payroll No, the last day and rehire, and Create saves them; Sunny never asks for payroll again",
    report: REPORT,
    status: "fixed", // CONFIRMED_SPELLING_IS_THIS_PERSON_ENABLED is on in production (17 Dec 2026).
    fixFlags: [FLAG],
    run: (t) => holds(t, true),
  },
  {
    id: "dec17-exit-payroll-said-before-did-you-mean-model-leaves-payroll-out",
    title: "The same chat when the model leaves payroll out: the exit form's own reader reads \"No payroll deducation.\" from the first message, which is this person's",
    report: REPORT,
    status: "fixed", // CONFIRMED_SPELLING_IS_THIS_PERSON_ENABLED is on in production (17 Dec 2026).
    fixFlags: [FLAG],
    run: (t) => holds(t, false),
  },
  {
    id: "dec17-exit-payroll-unconfirmed-spelling-stays-other-person",
    title: "Control: without the Did-you-mean's yes (\"no\", keep the typed name), the first message is not tied to Rowan Kestrel by the confirmed-spelling rule",
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      vi.setSystemTime(new Date("2026-12-16T17:28:00Z"));
      t.directory([...STAFF]);
      t.as("salon_director", KEARNEY);
      t.loopModel!(loopStandIn((view): LoopDecision => {
        const card = lastResult(view, "propose_form") as CardOut;
        if (card) return { text: card.ask_exactly ?? "Here's the card." };
        return { tool: "propose_form", input: { template_key: "stc-exit", employee_name: "Rowan Kestral", person_evidence: evidenceFrom(view, "Rowan Kestral", managerTurns(view) - 1), exit_evidence: { ...evidenceFrom(view, "I need an exit form for Rowan Kestral", managerTurns(view) - 1), kind: "asks_for_exit_form" } } };
      }));
      const thread = t.thread();
      await thread.say(T1);
      await thread.say("no");
      // Kept as typed: the card is for the typed name, never seated as the roster's Rowan Kestrel.
      expect(thread.proposal?.employeeName ?? null).not.toBe("Rowan Kestrel");
    },
  },
];
