import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * AN OFFER LETTER'S PAY GOES IN THE BOX THE MANAGER NAMES; NO UNIT IS ASKED (HR, 9 Dec 2026; CLAUDE.md §2)
 * ============================================================================
 *
 * HR, in the 9 Dec meeting: "if someone tells Bubbles in the offer letter that it's for a general manager and the pay is
 * $45,000, Do they have to be specific to say it's $45,000 per year? Because if they just— because obviously we're not
 * paying $45 an hour. So that's, that's where I think, I don't know if we give them boxes where they enter the hourly
 * pay or an annual salary so that it always transfers over to the letter correctly."
 *
 * OFFER_PAY_BOXES_ENABLED (`offer-pay-boxes.ts`): the letter has "Hourly pay ($ per hour)" and "Annual salary ($ per
 * year)". The chat writes the box the manager's words name, as their statement; with an amount and no unit, the card's
 * propose_form result asks "Is $45,000 per hour or per year?" and nothing is written. This app's letters are the ASD and
 * SDIT letters (no General Manager letter), so the manager's words name the SDIT letter. Every person is invented.
 */
const REPORT = `HR, 9 Dec 2026: "the pay is $45,000, Do they have to be specific to say it's $45,000 per year? … I don't know if we give them boxes where they enter the hourly pay or an annual salary so that it always transfers over to the letter correctly"; invented people`;
const FLAG = "OFFER_PAY_BOXES_ENABLED";
const CANDIDATE = "Quinn Adler";
const ASKED = `SDIT offer letter for ${CANDIDATE}, the pay is $45,000`;
const QUESTION = "Is $45,000 per hour or per year?";

/** The stand-in proposes the SDIT letter on the manager's first message, and answers in words after that. */
function offerStandIn(t: ReplayContext, onEdit?: (view: LoopView) => Record<string, unknown> | null) {
  const model = loopStandIn((view: LoopView) => {
    const edit = onEdit?.(view);
    if (edit && !lastResult(view, "edit_form")) return { tool: "edit_form", input: edit };
    if (edit) return { text: "Done." };
    if (view.turns.filter((turn) => turn.role === "user").length === 1 && !lastResult(view, "propose_form")) {
      return { tool: "propose_form", input: { template_key: "sdit-offer-letter", employee_name: CANDIDATE } };
    }
    const asked = lastResult(view, "propose_form")?.ask_exactly;
    return { text: typeof asked === "string" ? `Here's the offer letter for ${CANDIDATE}. ${asked}` : `Here's the offer letter for ${CANDIDATE}.` };
  });
  t.loopModel!(model);
  return model;
}

function proposeOutput(model: ReturnType<typeof loopStandIn>): Record<string, unknown> {
  return (model.views.flatMap((view) => view.results.filter((result) => result.tool === "propose_form")).at(-1)?.output ?? {}) as Record<string, unknown>;
}

export const DEC9_HR_OFFER_PAY_BOXES_CASES: ReplayCase[] = [
  {
    id: "dec9-hr-offer-pay-no-unit-is-asked",
    title: `"${ASKED}": the card's propose_form result asks "${QUESTION}" and never guesses which box`,
    report: REPORT,
    // Changed on purpose: was open in production; OFFER_PAY_BOXES_ENABLED is on there since 11 Dec 2026 (owner: "switch on").
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) throw new Error("needs AGENT_LOOP_ENABLED (on in production)");
      vi.setSystemTime(new Date("2026-12-09T16:00:00Z"));
      t.directory(STAFF);
      t.as("salon_director", KEARNEY);
      const model = offerStandIn(t);
      const thread = t.thread();
      const reply = await thread.say(ASKED);
      expect(thread.proposal, `no offer letter card:\n${reply.content}`).toMatchObject({ templateKey: "sdit-offer-letter" });
      const output = proposeOutput(model);
      expect(output.ask_exactly, JSON.stringify(output).slice(0, 800)).toBe(QUESTION);
      expect(reply.content).toContain(QUESTION);
    },
  },
  {
    id: "dec9-hr-offer-pay-per-year-answer-fills-annual-salary",
    title: `"${ASKED}", then "per year", then Create: Annual salary holds 45,000 and Hourly pay is empty (the letter reads $45,000 per year)`,
    report: REPORT,
    // Changed on purpose: was open in production; OFFER_PAY_BOXES_ENABLED is on there since 11 Dec 2026 (owner: "switch on").
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) throw new Error("needs AGENT_LOOP_ENABLED (on in production)");
      vi.setSystemTime(new Date("2026-12-09T16:00:00Z"));
      t.directory(STAFF);
      t.as("salon_director", KEARNEY);
      offerStandIn(t);
      const thread = t.thread();
      await thread.say(ASKED);
      await thread.say("per year");
      const id = await thread.create();
      const values = t.values(id);
      expect(values.pay_annual, JSON.stringify(values)).toBe("45,000");
      expect(values.pay_hourly ?? "").toBe("");
    },
  },
  {
    id: "dec9-hr-offer-pay-edit-names-the-box",
    title: '"change the pay to $18 an hour" on the letter: edit_form writes Hourly pay 18 and clears Annual salary; "make it 18" (no unit) is asked about, not written',
    report: REPORT,
    // Changed on purpose: was open in production; OFFER_PAY_BOXES_ENABLED is on there since 11 Dec 2026 (owner: "switch on").
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) throw new Error("needs AGENT_LOOP_ENABLED (on in production)");
      vi.setSystemTime(new Date("2026-12-09T16:00:00Z"));
      t.directory(STAFF);
      t.as("salon_director", KEARNEY);
      let instanceId = "";
      let edit: Record<string, string> | null = null;
      const model = offerStandIn(t, () => (edit ? { instance_id: instanceId, values: edit } : null));
      const thread = t.thread();
      await thread.say(`SDIT offer letter for ${CANDIDATE}, $45,000 per year`);
      instanceId = await thread.create();
      expect(t.values(instanceId).pay_annual).toBe("45,000");

      edit = { pay_hourly: "18" };
      await thread.say("make it 18");
      const unclear = (model.views.flatMap((view) => view.results.filter((result) => result.tool === "edit_form")).at(-1)?.output ?? {}) as Record<string, unknown>;
      expect(unclear.ask_exactly, JSON.stringify(unclear)).toBe("Is $18 per hour or per year?");
      expect(t.values(instanceId).pay_annual).toBe("45,000");
      expect(t.values(instanceId).pay_hourly ?? "").toBe("");

      await thread.say("change the pay to $18 an hour");
      expect(t.values(instanceId).pay_hourly).toBe("18");
      expect(t.values(instanceId).pay_annual ?? "").toBe("");
    },
  },
];
