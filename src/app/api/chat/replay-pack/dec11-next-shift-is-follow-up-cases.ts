import { expect, vi } from "vitest";

import { KEARNEY, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * "HER NEXT SHIFT IS SUNDAY DEC 13" IS THE FOLLOW-UP DATE (silent-failure scan, 11 Dec 2026; NEXT_SHIFT_IS_FOLLOW_UP_ENABLED)
 * ============================================================================
 *
 * Port from the sibling app (mechanism only; same code, same production flags here). There, a manager's Corrective Action,
 * 10 Dec 2026 (production, FOLLOW_UP_DATE_REQUIRED_ENABLED on). The card said
 * "Follow-up date: not set — enter <first name>'s next scheduled shift." She answered "her next shift is sunday  dec 13,
 * payroll deduct does not apply". The date went into the Observation, the same reply still said "Follow-up date: not set",
 * and "dec 13" was read as a second incident date, so the card came back with no form date and no Create button
 * (supportsInlineDraft false, not_on_card form_date several_dates_not_chosen) while the reply said "press Create when it
 * looks right". She wrote "where is the create button i need to press", then "there is no create draft button for me to
 * press", and got "Scroll down on the card itself … Try refreshing the page". She typed "follow up date is 12/13/26" to get
 * a card she could create.
 *
 * The manager's words are hers, as typed there; the employee's and the manager's names in them are replaced by invented ones.
 */
const REPORT = `The sibling app's silent-failure scan, 11 Dec 2026 (10 Dec): "her next shift is sunday  dec 13, payroll deduct does not apply" — the card still asked for the follow-up date and lost its Create button; then "there is no create draft button for me to press"`;
const FLAG = "NEXT_SHIFT_IS_FOLLOW_UP_ENABLED";
const OPEN = "a next-shift date is not the follow-up date, and is read as an incident date, so the card loses its Create button";
const PERSON: DirectoryRow = { id: "e-dec11-tamsin-vale", firstName: "Tamsin", lastName: "Vale", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const FIRST = `make me a corrective action for Tamsin Vale, I have made her a choacing form but have not been able to give that yet because I have not worked with her.  On saturday she sent me a message through woven " Hey Corinne my coach is having us practice tomorrow i wont be able to come to work." She was scheduled for that next day. I replied "Hey our policy is you need to find someone to cover your shift."  I then made the coaching but have not been able to give that to her as I have not seen her, yesterday I left at 3:00 and recieved another woven message from her at 3:24 stating " Hey Corinne I'm having car trouble and trying to find a ride but its not looking good rn."  her shift started at 4, I saw the message at 4:14 and replied "I am just now seeing this, I was driving home.  We're you able to get to work?  Please read the policy on calling in and being late, a message is not an acceptable form of communication it must be a pone call for this."  I then tried to call her at 4:29 and it went straight to voice mail, I left a voice message for her to call me, and then at 4:36 i sent her a text message that said "Tam I left you a voice message, you need to call me immediately please."  She responded at 5:37 and said "I'm coming my dad found me a ride".  She was clocked in at 5:55`;
const NEXT_SHIFT = "her next shift is sunday  dec 13, payroll deduct does not apply";
const NO_BUTTON = "there is no create draft button for me to press";
const ACCOUNT = "On Saturday, Tamsin sent a Woven message saying she could not come to work the next day, when she was scheduled. Yesterday she messaged at 3:24 about car trouble; her shift started at 4:00 and she clocked in at 5:55.";
const ASK = "Follow-up date: not set — enter Tamsin's next scheduled shift.";

/** 10 Dec 2026, 11:16 AM Central: the time of the chat. */
function start(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-12-10T17:16:00Z"));
  t.directory([PERSON]);
  t.as("salon_director", KEARNEY);
  return t.thread();
}

/** The facts of the last propose_form this model saw. */
function cardFacts(model: { views: LoopView[] }): Record<string, unknown> {
  const output = model.views.flatMap((view) => view.results).filter((result) => result.tool === "propose_form").at(-1)?.output as { facts?: Record<string, unknown> } & Record<string, unknown> | undefined;
  return { ...(output ?? {}), ...(output?.facts ?? {}) };
}

/** The Corrective Action card, as the model proposed it: the account, Attendance (both), and what this turn adds. */
const caCard = (view: LoopView, extra: Record<string, unknown> = {}): LoopDecision => {
  const back = view.turns.filter((turn) => turn.role === "user" && (turn.messageIds?.length ?? 0) > 0).length - 1;
  return {
    tool: "propose_form",
    input: { template_key: "dpoa", employee_id: PERSON.id, policy: "Attendance", attendance: "both", attendance_evidence: evidenceFrom(view, "i wont be able to come to work", back), what_happened: ACCOUNT, ...extra },
  };
};

/** Turn 1, as it ran: the card asks for her next scheduled shift. */
async function firstCard(t: ReplayContext, thread: ReturnType<ReplayContext["thread"]>) {
  const model = loopStandIn((view) => (lastResult(view, "propose_form") ? { text: "Here's the Corrective Action Form for **Tamsin**." } : caCard(view)));
  t.loopModel!(model);
  const reply = await thread.say(FIRST);
  expect(reply.formProposal?.supportsInlineDraft, "the first card offers Create").toBe(true);
  expect(cardFacts(model).follow_up_not_set).toEqual({ say_exactly: ASK });
}

const loopOnly = (replay: Omit<ReplayCase, "run"> & { run: (t: ReplayContext) => Promise<void> }): ReplayCase => ({
  ...replay,
  async run(t) {
    /* Stand-ins replay the model's turns: they prove the card's facts, the record and Create, not a live model's wording. */
    if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
    await replay.run(t);
  },
});

export const DEC11_NEXT_SHIFT_IS_FOLLOW_UP_CASES: ReplayCase[] = [
  loopOnly({
    id: "dec11-next-shift-is-follow-up-date",
    title: `"${NEXT_SHIFT}": Dec 13 is the follow-up date (the card stops asking for it), the card keeps its date and its Create button, and Create saves follow-up 12/13`,
    report: REPORT,
    status: { open: OPEN },
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      await firstCard(t, thread);
      const model = loopStandIn((view) =>
        lastResult(view, "propose_form")
          ? { text: "Here's the Corrective Action Form for **Tamsin**." }
          : caCard(view, { what_happened: `${ACCOUNT} Tamsin's next scheduled shift is Sunday, Dec 13.`, payroll_deduct: "no", payroll_evidence: evidenceFrom(view, "payroll deduct does not apply") }),
      );
      t.loopModel!(model);
      const reply = await thread.say(NEXT_SHIFT);
      const facts = cardFacts(model);
      expect(facts.follow_up_not_set, "the card still asks for the follow-up date she just gave").toBeUndefined();
      expect(facts.follow_up_on_create, JSON.stringify(facts)).toEqual({ date: "2026-12-13", say_exactly: "Follow-up: Sun, Dec 13 (as you said; change it on the form)" });
      expect(reply.formProposal?.formDate, "the card lost its date: Dec 13 was read as an incident date").not.toBeNull();
      expect(reply.formProposal?.supportsInlineDraft, `no Create button: ${JSON.stringify(facts.not_on_card)}`).toBe(true);
      expect((facts.card as { create_offered?: boolean } | undefined)?.create_offered).toBe(true);
      const id = await thread.create();
      const row = (t.rows?.("form_instances") ?? []).find((candidate) => String(candidate.id) === id);
      expect(row?.follow_up_date, "Create did not save the follow-up date she gave").toBe("2026-12-13");
    },
  }),
  loopOnly({
    id: "dec11-next-shift-follow-up-word-not-incident-date",
    title: "\"write up Tamsin Vale for being late to her shift yesterday, follow up date is 12/13/26\": 12/13 is the follow-up, never an incident date, so the card is dated and offers Create",
    report: REPORT,
    // This app already kept 12/13 off the incident dates here with production's flags (the sibling app did not); the flag keeps it so.
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      const said = "write up Tamsin Vale for being late to her shift yesterday, follow up date is 12/13/26";
      const model = loopStandIn((view) =>
        lastResult(view, "propose_form")
          ? { text: "Here's the Corrective Action Form for **Tamsin**." }
          : { tool: "propose_form", input: { template_key: "dpoa", employee_id: PERSON.id, policy: "Attendance", attendance: "lateness", attendance_evidence: evidenceFrom(view, "late to her shift"), what_happened: "Tamsin was late to her shift yesterday." } },
      );
      t.loopModel!(model);
      const reply = await thread.say(said);
      const facts = cardFacts(model);
      expect(reply.formProposal?.supportsInlineDraft, `no Create button: ${JSON.stringify(facts.not_on_card)}`).toBe(true);
      expect(reply.formProposal?.formDate).toBe("2026-12-09");
      expect((facts.follow_up_on_create as { date?: string } | undefined)?.date).toBe("2026-12-13");
    },
  }),
  loopOnly({
    id: "dec11-no-create-button-said-not-scroll",
    title: `"${NO_BUTTON}" with a card that shows no Create button: the card's reply and the next turn both say what it is waiting for, never "press Create" or "scroll down"`,
    report: REPORT,
    status: { open: "a card with no Create button is not marked as such, so the reply sends the manager to it" },
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      /* A card still waiting for what happened has no Create button (awaitingIncident). */
      const first = loopStandIn((view) =>
        lastResult(view, "propose_form") ? { text: "Here's the Corrective Action Form for **Tamsin**." } : { tool: "propose_form", input: { template_key: "dpoa", employee_id: PERSON.id } },
      );
      t.loopModel!(first);
      const shown = await thread.say("make me a corrective action for Tamsin Vale");
      expect(shown.formProposal?.supportsInlineDraft, "this card was meant to show no Create button").toBe(false);
      const line = "There's no Create button on this card yet: tell me what happened, and I'll add it.";
      expect((cardFacts(first).create_not_offered as { say_exactly?: string } | undefined)?.say_exactly, JSON.stringify(cardFacts(first))).toBe(line);

      const next = loopStandIn(() => ({ text: line }));
      t.loopModel!(next);
      await thread.say(NO_BUTTON);
      const system = next.views[0]?.system ?? "";
      expect(system, "the model is not told this card shows no Create button").toContain("That card shows NO Create button yet");
      expect(system).toContain(line);
    },
  }),
];
