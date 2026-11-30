import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, headingWith, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * A CA FOR CLOTHING WORN ("WEARING A HOODIE TO WORK") CITES THE DRESS CODE
 * (WORN_CLOTHING_IS_DRESS_CODE_ENABLED, default off; port from Ask Bubbles cf9e1aa84, its QA's 17i live test, 11 Nov 2026)
 * ============================================================================
 *
 * The sibling app's QA typed "can you make a CA for <C> for wearing a hoodie to work?" and the card cited no policy. Here
 * the turn goes through the tool loop (AGENT_LOOP_ENABLED, as every production chat does). The loop's propose_form
 * already refuses a non-dress-code heading when the manager's words say "dress code", or clothing worn ON SHIFT
 * (`agent-loop/policy-fit.ts`); "to work" is neither, so a card the model cites under the Standards of Conduct, or under
 * no policy at all, is made as asked. With the flag on, the policy reader's worn-clothing reading (`forms/ca-policy.ts`,
 * `readFromApp: "dress_code"`) is a dress-code fit too: the card cites this manual's own Dress Code heading. The manager's
 * words are QA's, word for word; the person is the pack's invented directory person.
 */

const FLAG = "WORN_CLOTHING_IS_DRESS_CODE_ENABLED";
const REPORT = "Sibling app QA's 17i live test (11 Nov 2026): \"can you make a CA for <C> for wearing a hoodie to work?\" made a card with no Policy line";
const HOODIE_CA = "can you make a CA for Marnie Holloway for wearing a hoodie to work?";
const MARNIE = STAFF[0]!;

/** The manual's dress-code sections as this app's production manual prints them (page 15; `jba-manual-production-151.json`). */
const DRESS_CODE_CHUNK = {
  chunkIndex: 44,
  chunkId: "jba-44",
  locator: "Page 15 — Dress Code for The Company",
  page: 16,
  content:
    "Dress Code for The Company\nThe Company Employees are to keep a neat, clean, professional appearance at all times. Anyone\nviolating their Brand’s Dress code policy will be sent home to change into proper work attire.",
  section: "Dress Code for The Company",
  printedPage: 15,
  sections: [
    { heading: "Dress Code for The Company", page: 15 },
    { heading: "All Locations Dress Code", page: 15 },
  ],
};

type Out = { reason_code?: string; fits_headings?: string[]; card?: { policy?: string | null } } | null;
const policyOf = (thread: { proposal?: unknown }) => (thread.proposal as { policyLine?: string | null } | undefined)?.policyLine ?? "";

/** The live model: the card cited under `first`, and after a refusal the heading the refusal fits. */
const liveModel = (first: (view: LoopView) => string | null, account: string) =>
  loopStandIn((view): LoopDecision => {
    const tries = view.results.filter((result) => result.tool === "propose_form");
    const last = tries.at(-1)?.output as Out | undefined;
    if (last?.card) return { text: "Here's the Corrective Action Form for **Marnie Holloway**." };
    if (tries.length >= 3) return { text: "I couldn't make the card." };
    const policy = last?.fits_headings?.[0] ?? first(view);
    return {
      tool: "propose_form",
      input: {
        template_key: "dpoa",
        employee_id: MARNIE.id,
        person_evidence: evidenceFrom(view, "Marnie Holloway"),
        what_happened: account,
        ...(policy ? { policy } : {}),
      },
    };
  });

async function hoodieCard(t: ReplayContext, first: (view: LoopView) => string | null, said = HOODIE_CA, account = "Marnie Holloway wore a hoodie to work.") {
  expect(t.loopOn?.(), "the tool loop is off: this case is about the loop's path").toBe(true);
  vi.setSystemTime(new Date("2026-11-11T23:37:00Z"));
  t.directory(STAFF);
  t.as("salon_director", KEARNEY);
  t.manualAlsoHas?.([DRESS_CODE_CHUNK]);
  const model = liveModel(first, account);
  t.loopModel!(model);
  const thread = t.thread();
  await thread.say(said);
  expect(model.calls, "the tool loop did not answer the turn").toBeGreaterThan(0);
  expect(thread.proposal, "no Corrective Action card for Marnie Holloway").toMatchObject({ templateKey: "dpoa", employeeName: "Marnie Holloway" });
  return policyOf(thread);
}

export const NOV11_WORN_CLOTHING_DRESS_CODE_CASES: ReplayCase[] = [
  {
    id: "nov11-worn-clothing-hoodie-ca-cited-conduct",
    title: "\"can you make a CA for <C> for wearing a hoodie to work?\" (agent loop), cited under the Standards of Conduct: the card cites the manual's Dress Code heading",
    report: REPORT,
    status: { open: "the Standards of Conduct is kept: \"to work\" is no on-shift word, so the loop's dress-code fit does not read the hoodie" },
    fixFlags: [FLAG],
    async run(t) {
      const policy = await hoodieCard(t, (view) => headingWith(view, /standards of conduct/i));
      expect(policy, `the card does not cite Dress Code: ${policy}`).toMatch(/Dress Code/);
      expect(policy).not.toMatch(/Standards of Conduct/);
    },
  },
  {
    id: "nov11-worn-clothing-hoodie-ca-no-policy",
    title: "\"can you make a CA for <C> for wearing a hoodie to work?\" (agent loop), proposed with no policy: the card cites the manual's Dress Code heading, never no Policy line",
    report: REPORT,
    status: { open: "the card is made with no policy" },
    fixFlags: [FLAG],
    async run(t) {
      const policy = await hoodieCard(t, () => null);
      expect(policy, `the card does not cite Dress Code: ${policy || "(no policy)"}`).toMatch(/Dress Code/);
    },
  },
  {
    id: "nov11-worn-clothing-control-no-one-wears-it",
    title: "Control (the sibling's gate): \"…the order comes in hoodies and joggers and she stocked it late\" (agent loop): no one wore them, the Standards of Conduct the model cited stays",
    report: `${REPORT} (NEVER-BREAK: the sibling's gate, 12 Nov 2026)`,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      const policy = await hoodieCard(t, (view) => headingWith(view, /standards of conduct/i), "create a CA for Marnie Holloway, the order comes in hoodies and joggers and she stocked it late", "Marnie Holloway stocked the order late.");
      expect(policy, `a garment no one wore was read as the dress code: ${policy}`).toMatch(/Standards of Conduct/);
    },
  },
];
