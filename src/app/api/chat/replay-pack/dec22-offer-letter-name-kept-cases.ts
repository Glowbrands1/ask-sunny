import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * THE OFFER LETTER'S CANDIDATE IS NEVER ASKED FOR TWICE (production chats, 9 and 22 Dec 2026; CLAUDE.md §2)
 * ============================================================================
 *
 * "create an offer letter for <P>" → "Which role is this offer letter for?" → "Assistant Salon Director" → "Who is this
 * Assistant Salon Director Offer Letter for?". On 9 Dec: "create sd offer letter for <p>" → "create sdit" → "Who is this
 * … for?" → "<p> for <name> starting at 17/hr effective 12-14-26" → asked again. The words are the managers'; the
 * candidates are invented.
 */
const REPORT = "Daily scan, 22 Dec 2026 (and the 9 Dec chat): the offer letter asks who it is for after the manager already named the candidate";
const CANDIDATE = "Isolde Quennell";
const ROLE_QUESTION = "Which role is this offer letter for, Assistant Salon Director or Salon Director In Training?";

/** The model passes the letter the words name and the candidate it read, as the live one did; it asks what the tool says to ask. */
function start(t: ReplayContext, candidate: string | null = CANDIDATE) {
  vi.setSystemTime(new Date("2026-12-21T23:56:00Z"));
  t.directory(STAFF);
  t.as("salon_director", KEARNEY);
  t.loopModel!(loopStandIn((view: LoopView) => {
    const result = lastResult(view, "propose_form");
    if (result) return { text: typeof result.ask_exactly === "string" ? result.ask_exactly : "Here's the offer letter." };
    const said = view.turns.filter((turn) => turn.role === "user").map((turn) => turn.text).join(" ");
    if (/\bsd offer letter/.test(said) && !/sdit/.test(said)) return { text: `Which one do you want for ${CANDIDATE}?` };
    return { tool: "propose_form", input: { template_key: /sdit/.test(said) ? "sdit-offer-letter" : "asd-offer-letter", ...(candidate ? { employee_name: candidate } : {}) } };
  }));
  return t.thread();
}
const skip = (t: ReplayContext) => !t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1";

export const DEC22_OFFER_LETTER_NAME_KEPT_CASES: ReplayCase[] = [
  {
    id: "dec22-offer-letter-role-answer-keeps-candidate",
    title: `"create an offer letter for ${CANDIDATE}", then "Assistant Salon Director": the ASD letter's card for ${CANDIDATE}, never "Who is this … for?"; Create saves it for that name`,
    report: REPORT,
    status: "fixed",
    async run(t) {
      if (skip(t)) return;
      const thread = start(t);
      expect((await thread.say(`create an offer letter for ${CANDIDATE}`)).content).toContain(ROLE_QUESTION);
      const reply = await thread.say("Assistant Salon Director");
      expect(reply.content).not.toMatch(/Who is this/);
      expect(thread.proposal, reply.content).toMatchObject({ templateKey: "asd-offer-letter", employeeName: CANDIDATE, status: "ready" });
      const id = await thread.create();
      expect((t.forms() as { id: string; employee_name?: string }[]).find((form) => form.id === id)?.employee_name).toBe(CANDIDATE);
    },
  },
  {
    id: "dec22-offer-letter-lower-case-candidate-kept",
    title: "The 9 Dec chat: \"create sd offer letter for <p>\" (lower case), then \"create sdit\": the SDIT letter's card for that name, never asked again",
    report: REPORT,
    status: "fixed",
    async run(t) {
      if (skip(t)) return;
      const thread = start(t);
      await thread.say(`create sd offer letter for ${CANDIDATE.toLowerCase()}`);
      const reply = await thread.say("create sdit");
      expect(thread.proposal, reply.content).toMatchObject({ templateKey: "sdit-offer-letter", employeeName: CANDIDATE });
      expect(await thread.create()).toBeTruthy();
    },
  },
  {
    id: "dec22-offer-letter-lower-case-name-with-details",
    title: "\"create sdit offer letter\", then \"<p> for kearney starting at 17/hr effective 12-14-26\" (lower case): the card for that name; the letter is dated today, never the start date",
    report: REPORT,
    status: "fixed",
    async run(t) {
      if (skip(t)) return;
      const thread = start(t);
      expect((await thread.say("create sdit offer letter")).content, "a name nobody typed was used").toMatch(/Who is this/);
      const reply = await thread.say(`${CANDIDATE.toLowerCase()} for kearney starting at 17/hr effective 12-14-26`);
      expect(thread.proposal, reply.content).toMatchObject({ templateKey: "sdit-offer-letter", employeeName: CANDIDATE, formDate: "2026-12-21" });
    },
  },
  {
    id: "dec22-offer-letter-finished-request-name-not-carried",
    title: "Control: after one candidate's letter card, \"create an ASD offer letter\" asks who it is for, even when the model passes the earlier candidate",
    report: REPORT,
    status: "fixed",
    async run(t) {
      if (skip(t)) return;
      const thread = start(t);
      await thread.say(`create an ASD offer letter for ${CANDIDATE}`);
      expect(thread.proposal?.employeeName).toBe(CANDIDATE);
      expect((await thread.say("create an ASD offer letter")).content).toMatch(/Who is this Assistant Salon Director Offer Letter for\?/);
    },
  },
];
