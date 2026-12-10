import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision } from "./loop-stand-in";

/**
 * ============================================================================
 * A TERMINATION CARD SAYS FINALIZE IS HOW HR APPROVAL IS ASKED (Pau, 7 Dec 2026; wording awaiting Pau's decision)
 * ============================================================================
 *
 * Pau: "find why two termination CA drafts were exported several times but never finalized and no HR approval was
 * requested". Both cards (2 Dec 2026, made by a district manager) said "Termination needs your DM/HR approval before you
 * finalize." She downloaded each draft two or three times and never pressed "Finalize and send for approval", which is
 * the only way the app asks HR. TERMINATION_FINALIZE_SENDS_TO_HR_WORDING_ENABLED (default off) names the button. Invented
 * names only (Remy Calder).
 */

const REPORT = "Pau, 7 Dec 2026: two termination CA drafts were exported several times but never finalized, and no HR approval was requested";
const FLAG = "TERMINATION_FINALIZE_SENDS_TO_HR_WORDING_ENABLED";
const offline = process.env.AGENT_LOOP_LIVE !== "1";
const ACCOUNT = "She was a no call no show on 11/12.";

export const DEC7_AGENT_LOOP_TERMINATION_SEND_TO_HR_CASES: ReplayCase[] = [
  {
    id: "dec7-termination-card-names-finalize-and-send",
    title: "\"termination CA for Remy Calder\": the card says Finalize and send for approval sends it to HR, and that downloading does not",
    report: REPORT,
    status: { open: `${FLAG} is off in production` },
    fixFlags: ["AGENT_LOOP_ENABLED", FLAG],
    async run(t) {
      if (!t.loopOn?.() || !offline) return;
      vi.setSystemTime(new Date("2026-11-14T22:40:00Z"));
      t.directory([...STAFF]);
      t.as("salon_director", KEARNEY);
      t.loopModel!(loopStandIn((view): LoopDecision => {
        const result = lastResult(view, "propose_form") as { facts?: { termination_stated?: { approval: string } } } | null;
        if (!result) return { tool: "propose_form", input: { level_evidence: evidenceFrom(view), template_key: "dpoa", employee_id: "e-2", what_happened: ACCOUNT, incident_date: "2026-11-12", warning_level: "termination" } };
        return { text: `Here's the Corrective Action Form for **Remy Calder**.\n\n**Type of Warning:** Termination, as you said — I'll tick it on the form.\n${result.facts?.termination_stated?.approval ?? ""}` };
      }));
      const reply = await t.thread().say(`termination CA for remy calder. ${ACCOUNT}`);
      expect(reply.content, "the card is not a termination").toMatch(/Termination, as you said/);
      expect(reply.content, "the card does not say Finalize is how HR approval is asked").toMatch(/press \*\*Finalize and send for approval\*\* on the form: that sends it to HR/);
      expect(reply.content).toMatch(/Downloading or printing it does not\./);
      expect(reply.content).not.toMatch(/approval before you finalize/);
    },
  },
];
