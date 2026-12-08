import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopDecision } from "./loop-stand-in";

/**
 * ============================================================================
 * AN MSB CORRECTIVE ACTION CITES THE STANDARDS OF CONDUCT (HR, 8 Dec 2026)
 * ============================================================================
 *
 * HR's test on production, word for word (the employee's name is invented: Remy Calder is on the replay roster):
 *   "create a verbal ca for msb for remy calder" → a Corrective Action card
 *   "remy was below in 3 msb areas" → the card cited "Other — Must See Behaviors"
 *   "policy violated is standards of conduct" → "MSB corrective actions use **Other — Must See Behaviors**, not
 *   Standards of Conduct, so I've kept the policy as is."
 *
 * The business owner (3 Dec 2026): the only policy that covers sales performance is the Standards of Conduct; on an
 * MSB corrective action the "policy violated is always standards of conduct, no reference to policy manual". The
 * rules book now says so, MSB cards cite "Standards of Conduct" with no page and no manual, a policy naming MSB itself
 * is read as the Standards of Conduct, and a policy the manager names for the card on screen goes on the card.
 */

const REPORT = "HR, 8 Dec 2026: \"policy violated is standards of conduct\" on an MSB CA was refused (\"MSB corrective actions use Other — Must See Behaviors\")";

type Card = { card?: { employee?: string; policy?: string | null }; error?: string } | null;
type Staff = { matches?: { employee_id: string }[] } | null;

async function salon(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-12-08T13:19:00Z"));
  t.directory([...STAFF]);
  t.as("salon_director", KEARNEY);
}

const policyLine = (proposal: unknown) => (proposal as { policyLine?: string | null } | undefined)?.policyLine ?? null;

export const DEC8_HR_MSB_POLICY_CASES: ReplayCase[] = [
  {
    id: "dec8-hr-msb-ca-policy-violated-is-standards-of-conduct",
    title: 'HR\'s MSB CA: "policy violated is standards of conduct" puts the Standards of Conduct on the card, with no page and no manual',
    report: REPORT,
    status: "fixed",
    async run(t) {
      if (!t.loopOn?.()) return;
      await salon(t);
      // The stand-in cites what the old ruling taught ("Other — Must See Behaviors"), then what the manager named.
      let turn = 0;
      const standIn = loopStandIn((view): LoopDecision => {
        const staff = lastResult(view, "find_staff") as Staff;
        const card = lastResult(view, "propose_form") as Card;
        if (!staff) return { tool: "find_staff", input: { name: "Remy Calder" } };
        if (!card) {
          if (turn === 0) return { tool: "propose_form", input: { template_key: "dpoa", employee_id: staff.matches?.[0]?.employee_id, warning_level: "verbal" } };
          return turn === 1
            ? { tool: "propose_form", input: { template_key: "dpoa", employee_id: staff.matches?.[0]?.employee_id, warning_level: "verbal", policy: "Other — Must See Behaviors", what_happened: "Remy was below in 3 Must See Behaviors areas." } }
            : { tool: "propose_form", input: { template_key: "dpoa", employee_id: staff.matches?.[0]?.employee_id, warning_level: "verbal", policy: "Standards of Conduct", what_happened: "Remy was below in 3 Must See Behaviors areas." } };
        }
        return { text: `Here's the Corrective Action Form for **Remy**.\n\n**Policy:** ${card.card?.policy ?? ""}` };
      });
      t.loopModel!(standIn);
      const thread = t.thread();
      await thread.say("create a verbal ca for msb for remy calder");
      turn = 1;
      const second = await thread.say("remy was below in 3 msb areas");
      expect(policyLine(thread.proposal), `MSB was cited as Other — Must See Behaviors:\n${second.content}`).toBe("Standards of Conduct");
      turn = 2;
      const third = await thread.say("policy violated is standards of conduct");
      expect(third.content, "the manager's policy was refused").not.toMatch(/kept the policy|Other — Must See Behaviors/i);
      expect(policyLine(thread.proposal)).toBe("Standards of Conduct");
      expect(policyLine(thread.proposal) ?? "", "an MSB CA cites no page and no policy manual").not.toMatch(/p\.\s*\d|Policy Manual/i);
      const system = standIn.views.at(-1)?.system ?? "";
      expect(system, "the rules book still sends MSB to Other").not.toMatch(/its policy is "Other — Must See Behaviors"/);
      expect(system).toMatch(/must see behaviors[^.]*is the Standards of Conduct/i);
      expect(system).toMatch(/A policy the manager names for the card on screen[^.]*goes on the card/);
    },
  },
];
