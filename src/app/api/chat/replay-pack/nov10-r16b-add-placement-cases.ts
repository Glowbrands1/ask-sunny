import { expect, vi } from "vitest";

import { KEARNEY, type ReplayCase } from "./cases";
import { lastResult, loopStandIn, type LoopDecision } from "./loop-stand-in";
import { OTTOLINE, REFUSAL_ROSTER } from "./nov7-step-b-refusals-scenarios";

/**
 * ============================================================================
 * AN ADDED SENTENCE GOES UNDER OBSERVED, NEVER GLUED INTO EXPECTATION (ported from Ask Bubbles 1f481b675)
 * ============================================================================
 *
 * QA's Bubbles round-16b live test (10 Nov 2026; the person invented, the refusal roster's): on a saved coaching draft
 * whose Details of Coaching read "Observed: … / Expectation: … / Going Forward: …", "can you add that she was reminded
 * of the policy" put the new sentence INSIDE the Expectation paragraph ("…unable to attend. Ottoline was reminded of the
 * policy.") instead of as its own line under Observed. Here through the agent loop, as every Sunny chat runs: the model
 * writes the whole field back with the sentence glued onto the Expectation paragraph (edit_form, the one writer's
 * revision path). ADD_OUT_OF_OTHER_SECTIONS_ENABLED moves those words under Observed.
 */
const FLAG = "AGENT_LOOP_ENABLED";
const SAID = "can you add that she was reminded of the policy";
const REQUEST = "create a coaching form for Ottoline Ormsworth, she missed the monthly meeting on 10/10/26";
const EXPECTATION = "Ottoline is expected to attend every scheduled meeting or tell the manager in advance if unable to attend.";
const DETAILS = `Observed:\nOttoline Ormsworth missed the monthly meeting on 10/10/26.\n\nExpectation:\n${EXPECTATION}\n\nGoing Forward:\nOttoline will put every scheduled meeting on the calendar.`;
const ADDED = "Ottoline was reminded of the policy.";
const REPORT = "Ported from Ask Bubbles (QA's round-16b live test, 10 Nov 2026): the added sentence went inside the Expectation paragraph";

function placed(details: string): void {
  const observed = details.split(/\n\s*(?=Expectation:|Going Forward:)/)[0] ?? "";
  expect(observed, `the added sentence is not under Observed:\n${details}`).toContain(ADDED);
  expect(details, `the added sentence is glued into another section:\n${details}`).not.toMatch(/unable to attend\.\s*Ottoline was reminded/);
  expect(details, "the Expectation lost its words").toContain(EXPECTATION);
  expect(details, "the account lost its words").toMatch(/missed the monthly meeting on 10\/10\/26/);
}

export const NOV10_R16B_ADD_PLACEMENT_CASES: ReplayCase[] = [
  {
    id: "nov10-r16b-add-reminded-glued-into-expectation",
    title: "\"can you add that she was reminded of the policy\": the loop writes the sentence glued onto the Expectation paragraph; it is saved under Observed",
    report: REPORT,
    status: { open: "the saved Details of Coaching have the sentence inside the Expectation paragraph" },
    fixFlags: [FLAG, "ADD_OUT_OF_OTHER_SECTIONS_ENABLED"],
    async run(t) {
      // Production runs every chat on the loop; a run without it (the flags-off parity child) has nothing to check here.
      if (!t.loopOn?.()) throw new Error("the agent loop is off: this case is about the loop's write");
      vi.setSystemTime(new Date("2026-11-10T15:00:00Z"));
      t.directory(REFUSAL_ROSTER);
      t.as("salon_director", KEARNEY);
      t.loopModel!(loopStandIn((view): LoopDecision => {
        if (!lastResult(view, "find_staff")) return { tool: "find_staff", input: { name: "Ottoline Ormsworth" } };
        if (!lastResult(view, "propose_form")) return { tool: "propose_form", input: { template_key: "coaching", employee_id: OTTOLINE.id, what_happened: "Ottoline Ormsworth missed the monthly meeting on 10/10/26.", incident_date: "2026-10-10" } };
        return { text: "Here's the Coaching Form for **Ottoline Ormsworth**." };
      }));
      const thread = t.thread();
      await thread.say(REQUEST);
      const id = await thread.create();
      t.typeOnForm(id, { coaching_details: DETAILS });
      // The live shape: the whole field back, the new sentence on the end of the Expectation paragraph.
      t.loopModel!(loopStandIn((view): LoopDecision => {
        if (!lastResult(view, "edit_form")) return { tool: "edit_form", input: { instance_id: id, values: { coaching_details: DETAILS.replace(EXPECTATION, `${EXPECTATION} ${ADDED}`) } } };
        return { text: `Added to the Details of Coaching: ${ADDED}` };
      }));
      await thread.say(SAID);
      placed(t.values(id).coaching_details ?? "");
    },
  },
];
