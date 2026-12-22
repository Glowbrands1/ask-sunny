import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, headingWith, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * A PASTED COACHING ACCOUNT IS NOT A REWORD ASK; "SEPARATE INCIDENT" IS KEPT FOR A CARD DATED TODAY (22 Dec 2026)
 * ============================================================================
 *
 * A production chat in the sibling app, 22 Dec 2026 (Manila). The manager pasted the whole account; it says leaders are "expected to
 * exercise sound professional judgment". "sound professional" was read as "make it sound professional", so the reply was
 * "I can't reword the whole account … tell me what happened, and I'll add it.", in five chats. The expectations
 * ("Demonstrate sound professional judgment …") were refused the same way.
 *
 * Then the card was made, dated today, and Create refused it: a coaching for that person had been finalized that day.
 * "this is separate incicdent. finalize this" changed nothing, because the answer was kept only for a card that carries a
 * date: "i keep clicking create draft and it wont". The words are the manager's; the person is invented.
 */
const REPORT = "Daily scan, 22 Dec 2026: \"I can't reword the whole account\" to a pasted coaching account, and \"i keep clicking create draft and it wont\"";
const P: DirectoryRow = { id: "e-orla-averstone", firstName: "Orla", lastName: "Averstone", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Assistant Salon Director" };
const START = "create coaching Orla Averstone";
const OBSERVED = `Management received a photograph posted on social media depicting Orla, Assistant Salon Director, kissing an employee who reports directly to her. The employee pictured indicated that the interaction was intended as a joke. Additionally, HR received a complaint from a former employee alleging favoritism by Orla.

Regardless of the stated intent, employees in leadership positions are expected to exercise sound professional judgment and maintain appropriate boundaries with employees under their supervision.

The purpose of this coaching is to reinforce expectations regarding professionalism, leadership boundaries, fairness, consistency and leadership accountability. This coaching does not constitute a finding that favoritism occurred or that a romantic relationship exists.`;
const EXPECTATIONS = `Effective immediately, Orla is expected to:

Maintain appropriate professional boundaries with all employees.

Demonstrate sound professional judgment in interactions with employees, including on social media.

Treat all employees fairly, respectfully and consistently.`;
const ADD = `add Expectation: ${EXPECTATIONS}`;
const SEPARATE = "this is separate incicdent. finalize this";
const ASKED = /already has a Coaching for 12\/21 \(finalized 12\/21\)\. Do you want to open that one, or is this a separate incident\?/;

function onFileToday(t: ReplayContext): void {
  (t.forms() as Record<string, unknown>[]).push({
    id: "co-orla-1221", ...t.templateIds!("coaching"), variant_key: null, employee_role: null, location_id: KEARNEY.primaryAreaId, location_name: "NE Kearney",
    created_by: "another-manager", created_by_role: "salon_director", source: "ask_sunny", status: "finalized", follow_up_date: null, archived_at: null,
    revises_instance_id: null, template_key: "coaching", template_name: "Coaching Form", employee_name: "Orla Averstone", form_date: "2026-12-21",
    created_at: "2026-12-21T16:43:56Z", updated_at: "2026-12-21T16:47:15Z", finalized_at: "2026-12-21T16:47:15Z",
  });
  t.typeOnForm("co-orla-1221", { coaching_details: "Orla was coached on salon standards." });
}

type Result = { card?: unknown; reason_code?: string; reword_paused?: boolean; ask_exactly?: string } | null;

/** The model puts the pasted words on the card as they are, with no date (the manager gave none). */
const model = () =>
  loopStandIn((view: LoopView): LoopDecision => {
    const result = lastResult(view, "propose_form") as Result;
    if (result?.reword_paused && !result.card) return { text: "I can't reword the whole account, but I can change any line you give me — tell me what to change." };
    if (result?.card) return { text: "Here's the Coaching Form for **Orla**." };
    if (result) return { text: result.ask_exactly ?? `refused: ${result.reason_code}` };
    const said = view.turns.filter((turn) => turn.role === "user" && !turn.text.includes("[app check]")).map((turn) => turn.text);
    const last = said.at(-1) ?? "";
    const pastedBack = said.length - 1 - said.findIndex((text) => text.includes("Management received a photograph"));
    const account = said.some((text) => text.includes("Management received a photograph")) ? (said.some((text) => text.startsWith("add Expectation")) ? `${OBSERVED}\n\nExpectation: ${EXPECTATIONS}` : OBSERVED) : null;
    return {
      tool: "propose_form",
      input: {
        template_key: "coaching", employee_id: P.id, person_evidence: evidenceFrom(view, "Orla", account ? pastedBack : 0),
        ...(account ? { what_happened: account, policy: headingWith(view, /conduct/i) } : {}),
        ...(last === SEPARATE ? { separate_incident_evidence: evidenceFrom(view, "this is separate incicdent", 0) } : {}),
      },
    };
  });

function start(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-12-21T18:00:00Z"));
  t.directory([...STAFF, P]);
  t.as("salon_director", KEARNEY);
  t.loopModel!(model());
  return t.thread();
}

/** The loop is what these live in: off, or live, there is nothing to replay. */
const skip = (t: ReplayContext) => !t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1";

export const DEC22_PASTED_COACHING_CASES: ReplayCase[] = [
  {
    id: "dec22-pasted-account-sound-professional-judgment-is-the-account",
    title: "\"create coaching <P>\", then the pasted account (\"… expected to exercise sound professional judgment …\"), then \"add Expectation: … Demonstrate sound professional judgment …\": both go on the card; never \"I can't reword the whole account\"",
    report: REPORT,
    status: "fixed",
    async run(t) {
      if (skip(t)) return;
      const thread = start(t);
      await thread.say(START);
      const pasted = await thread.say(OBSERVED);
      expect(pasted.content).not.toMatch(/can't reword|tell me what happened/i);
      expect(thread.proposal?.templateKey, pasted.content).toBe("coaching");
      expect(thread.proposal?.issue).toContain("sound professional judgment");
      expect(thread.proposal?.supportsInlineDraft).toBe(true);
      const added = await thread.say(ADD);
      expect(added.content).not.toMatch(/can't reword|tell me what happened/i);
      expect(thread.proposal?.issue).toContain("Demonstrate sound professional judgment in interactions with employees");
    },
  },
  {
    id: "dec22-undated-card-same-day-on-file-asks-then-separate-creates",
    title: "A coaching with no date said (saved dated today) and one finalized today: the reply asks before a card; \"this is separate incicdent. finalize this\" makes the card and Create saves",
    report: REPORT,
    status: "fixed",
    async run(t) {
      if (skip(t)) return;
      const thread = start(t);
      onFileToday(t);
      await thread.say(START);
      const asked = await thread.say(OBSERVED);
      expect(asked.content).toMatch(ASKED);
      const answered = await thread.say(SEPARATE);
      expect(thread.proposal?.supportsInlineDraft, answered.content).toBe(true);
      expect(await thread.create()).toBeTruthy();
    },
  },
  {
    id: "dec22-create-refused-same-day-then-separate-creates",
    title: "The other coaching is filed after the card is made: Create asks; \"this is separate incicdent. finalize this\" clears it, and Create saves",
    report: REPORT,
    status: "fixed",
    async run(t) {
      if (skip(t)) return;
      const thread = start(t);
      await thread.say(START);
      await thread.say(OBSERVED);
      onFileToday(t);
      await expect(thread.create()).rejects.toThrow(ASKED);
      const answered = await thread.say(SEPARATE);
      expect(answered.content).not.toMatch(/already has a Coaching/);
      expect(await thread.create()).toBeTruthy();
    },
  },
];
