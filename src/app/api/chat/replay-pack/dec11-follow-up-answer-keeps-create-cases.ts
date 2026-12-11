import { expect, vi } from "vitest";

import { KEARNEY, type DirectoryRow, type ReplayAnswer, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * THE FOLLOW-UP ANSWER KEEPS THE CREATE BUTTON (port from the sibling app; FOLLOW_UP_ANSWER_KEEPS_CREATE_ENABLED)
 * ============================================================================
 *
 * Port from the sibling app (mechanism only; same code, same production flags here). There, a manager's Corrective Action
 * chat, 10–11 Dec 2026 (FOLLOW_UP_DATE_REQUIRED_ENABLED on). The first card asked "Follow-up date: not set — enter
 * <first name>'s next scheduled shift." She answered "her next shift is sunday  dec 13, payroll deduct does not apply".
 * Dec 13 was not taken as the follow-up date but read as an incident date: the date question reopened, the form date was
 * cleared, and the new card came with no Create draft button (supportsInlineDraft false, create_offered false) while it
 * replaced the first card, so no Create button was left on screen. The replies still said "press Create"; "there is no
 * create draft button for me to press" got "scroll down … try refreshing". She pressed "Create a form from this
 * conversation" after two plain replies, and the turn looked only at the last reply (no card), so nothing recovered.
 *
 * Her words are as typed; the employee's and the manager's names in them are replaced by invented ones.
 */
const REPORT = `The sibling app's manager chat, 10–11 Dec 2026: "her next shift is sunday  dec 13, payroll deduct does not apply" — Dec 13 was read as an incident date and the Create draft button went; then "there is no create draft button for me to press"`;
const FLAG = "FOLLOW_UP_ANSWER_KEEPS_CREATE_ENABLED";
const PERSON: DirectoryRow = { id: "e-dec11-tamsin-vale", firstName: "Tamsin", lastName: "Vale", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const FIRST = `make me a corrective action for Tamsin Vale, I have made her a choacing form but have not been able to give that yet because I have not worked with her.  On saturday she sent me a message through woven " Hey Corinne my coach is having us practice tomorrow i wont be able to come to work." She was scheduled for that next day. I replied "Hey our policy is you need to find someone to cover your shift."  I then made the coaching but have not been able to give that to her as I have not seen her, yesterday I left at 3:00 and recieved another woven message from her at 3:24 stating " Hey Corinne I'm having car trouble and trying to find a ride but its not looking good rn."  her shift started at 4, I saw the message at 4:14 and replied "I am just now seeing this, I was driving home.  We're you able to get to work?  Please read the policy on calling in and being late, a message is not an acceptable form of communication it must be a pone call for this."  I then tried to call her at 4:29 and it went straight to voice mail, I left a voice message for her to call me, and then at 4:36 i sent her a text message that said "Tam I left you a voice message, you need to call me immediately please."  She responded at 5:37 and said "I'm coming my dad found me a ride".  She was clocked in at 5:55`;
const NEXT_SHIFT = "her next shift is sunday  dec 13, payroll deduct does not apply";
const WHERE = "where is the create button i need to press";
const NO_BUTTON = "there is no create draft button for me to press";
const BUTTON = "Create a form from this conversation.";
const ACCOUNT = "On Saturday, Tamsin sent a Woven message saying she could not come to work the next day, when she was scheduled. Yesterday she messaged at 3:24 about car trouble; her shift started at 4:00 and she clocked in at 5:55.";
const ASK = "Follow-up date: not set — enter Tamsin's next scheduled shift.";
const DEC13 = "Follow-up: Sun, Dec 13 (as you said; change it on the form)";
const NO_ACCOUNT_LINE = "There's no Create button on this card yet: tell me what happened, and I'll add it.";
/** A sentence in a reply that sends the manager to the card's Create button. */
const POINTS_AT_CREATE = /\*\*\s*Create(?:\s+draft)?\s*\*\*|\bCreate\s+draft\b|\bcreate\s+button\b|\bpress(?:ing)?\s+Create\b/i;
/** The reply without the line that says the card has no Create button yet (which names the button to say it is not there). */
const besidesLine = (reply: ReplayAnswer) => reply.content.replace(NO_ACCOUNT_LINE, "");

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

/** The manager turns the model was shown, newest last; `back` counts back from the newest. */
const managerTurnsBack = (view: LoopView) => view.turns.filter((turn) => turn.role === "user" && (turn.messageIds?.length ?? 0) > 0).length - 1;

/** The Corrective Action card, as the model proposed it: the account, Attendance (both), and what this turn adds. */
const caCard = (view: LoopView, extra: Record<string, unknown> = {}): LoopDecision => ({
  tool: "propose_form",
  input: { template_key: "dpoa", employee_id: PERSON.id, policy: "Attendance", attendance: "both", attendance_evidence: evidenceFrom(view, "i wont be able to come to work", managerTurnsBack(view)), what_happened: ACCOUNT, ...extra },
});

/** Turn 1, as it ran: the card offers Create and asks for her next scheduled shift. */
async function firstCard(t: ReplayContext, thread: ReturnType<ReplayContext["thread"]>): Promise<ReplayAnswer> {
  const model = loopStandIn((view) => (lastResult(view, "propose_form") ? { text: "Here's the Corrective Action Form for **Tamsin**." } : caCard(view)));
  t.loopModel!(model);
  const reply = await thread.say(FIRST);
  expect(reply.formProposal?.supportsInlineDraft, "the first card offers Create").toBe(true);
  expect(cardFacts(model).follow_up_not_set).toEqual({ say_exactly: ASK });
  return reply;
}

/** Turn 2, as the model proposed it in production: the next-shift sentence in the account, payroll No, no follow-up date passed. */
async function nextShiftAnswer(t: ReplayContext, thread: ReturnType<ReplayContext["thread"]>, extra: (view: LoopView) => Record<string, unknown> = () => ({})) {
  const model = loopStandIn((view) =>
    lastResult(view, "propose_form")
      ? { text: "Here's the Corrective Action Form for **Tamsin**.\n\nThe card above is still open; press Create when it looks right, or tell me what to change." }
      : caCard(view, { what_happened: `${ACCOUNT} Tamsin's next scheduled shift is Sunday, Dec 13.`, payroll_deduct: "no", payroll_evidence: evidenceFrom(view, "payroll deduct does not apply"), ...extra(view) }),
  );
  t.loopModel!(model);
  const reply = await thread.say(NEXT_SHIFT);
  return { reply, facts: cardFacts(model) };
}

const followUpOf = (t: ReplayContext, id: string) => (t.rows?.("form_instances") ?? []).find((row) => String(row.id) === id)?.follow_up_date ?? null;
const formDateOf = (t: ReplayContext, id: string) => (t.rows?.("form_instances") ?? []).find((row) => String(row.id) === id)?.form_date ?? null;

/** A plain reply turn: the model answers in words and calls no tool. */
async function plainTurn(t: ReplayContext, thread: ReturnType<ReplayContext["thread"]>, said: string, answer: string): Promise<ReplayAnswer> {
  t.loopModel!(loopStandIn(() => ({ text: answer })));
  return thread.say(said);
}

const loopOnly = (replay: Omit<ReplayCase, "run"> & { run: (t: ReplayContext) => Promise<void> }): ReplayCase => ({
  ...replay,
  async run(t) {
    /* Stand-ins replay the model's turns: they prove the card's facts, the record, the reply check and Create, not a live model's wording. */
    if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
    await replay.run(t);
  },
});

export const DEC11_FOLLOW_UP_ANSWER_KEEPS_CREATE_CASES: ReplayCase[] = [
  loopOnly({
    id: "dec11-follow-up-answer-manager-sequence",
    title: `The manager's sequence: "${NEXT_SHIFT}" in answer to the follow-up question: the follow-up is Sun, Dec 13, the form date stays, the Create draft button stays, and Create saves follow-up 12/13`,
    report: REPORT,
    status: { open: "Dec 13 is read as an incident date: the form date is cleared and the card has no Create button" },
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      const first = await firstCard(t, thread);
      const { reply, facts } = await nextShiftAnswer(t, thread);
      expect(facts.follow_up_not_set, "the card still asks for the follow-up date she just gave").toBeUndefined();
      expect(facts.follow_up_on_create, JSON.stringify(facts)).toEqual({ date: "2026-12-13", say_exactly: DEC13 });
      expect(reply.formProposal?.formDate, "the form date was cleared (Dec 13 read as an incident date)").toBe(first.formProposal?.formDate);
      expect(reply.formProposal?.formDate).not.toBeNull();
      expect(reply.formProposal?.supportsInlineDraft, `no Create draft button: ${JSON.stringify(facts.not_on_card)}`).toBe(true);
      expect((facts.card as { create_offered?: boolean } | undefined)?.create_offered).toBe(true);
      expect(facts.create_not_offered).toBeUndefined();
      const id = await thread.create();
      expect(followUpOf(t, id), "Create did not save the follow-up date she gave").toBe("2026-12-13");
      expect(formDateOf(t, id)).toBe(first.formProposal?.formDate);
    },
  }),
  loopOnly({
    id: "dec11-follow-up-answer-kept-on-next-card",
    title: `After "${NEXT_SHIFT}", "make it a verbal": the next card keeps follow-up Dec 13 and its Create button, and never asks for the follow-up again`,
    report: REPORT,
    status: { open: "the follow-up she gave is not kept, and the card asks for it again" },
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      await firstCard(t, thread);
      await nextShiftAnswer(t, thread);
      const model = loopStandIn((view) =>
        lastResult(view, "propose_form")
          ? { text: "Here's the Corrective Action Form for **Tamsin**." }
          : caCard(view, { what_happened: `${ACCOUNT} Tamsin's next scheduled shift is Sunday, Dec 13.`, payroll_deduct: "no", payroll_evidence: evidenceFrom(view, "payroll deduct does not apply", 1), warning_level: "verbal", level_evidence: evidenceFrom(view, "make it a verbal") }),
      );
      t.loopModel!(model);
      const reply = await thread.say("make it a verbal");
      const facts = cardFacts(model);
      expect(facts.follow_up_not_set, JSON.stringify(facts)).toBeUndefined();
      expect((facts.follow_up_on_create as { date?: string } | undefined)?.date).toBe("2026-12-13");
      expect(reply.formProposal?.supportsInlineDraft).toBe(true);
      const id = await thread.create();
      expect(followUpOf(t, id)).toBe("2026-12-13");
    },
  }),
  loopOnly({
    id: "dec11-follow-up-answer-model-reading",
    title: "\"write up Tamsin Vale for leaving early yesterday, her next shift is 12/13\" with the model's follow_up_date and the manager's words for it: follow-up 12/13, the card dated 12/9, Create offered",
    report: REPORT,
    status: { open: "12/13 is read as an incident date and the card has no Create button" },
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      const said = "write up Tamsin Vale for leaving early yesterday, her next shift is 12/13";
      const model = loopStandIn((view) =>
        lastResult(view, "propose_form")
          ? { text: "Here's the Corrective Action Form for **Tamsin**." }
          : { tool: "propose_form", input: { template_key: "dpoa", employee_id: PERSON.id, policy: "Attendance", attendance: "left_early", attendance_evidence: evidenceFrom(view, "leaving early yesterday"), what_happened: "Tamsin left early yesterday.", incident_date: "2026-12-09", follow_up_date: "2026-12-13", follow_up_evidence: evidenceFrom(view, "her next shift is 12/13") } },
      );
      t.loopModel!(model);
      const reply = await thread.say(said);
      const facts = cardFacts(model);
      expect(reply.formProposal?.supportsInlineDraft, JSON.stringify(facts.not_on_card)).toBe(true);
      expect(reply.formProposal?.formDate).toBe("2026-12-09");
      expect(facts.follow_up_on_create).toEqual({ date: "2026-12-13", say_exactly: "Follow-up: Sun, Dec 13 (as you said; change it on the form)" });
    },
  }),
  loopOnly({
    id: "dec11-follow-up-answer-never-invented",
    title: "No follow-up date the manager did not give: a model follow_up_date her words do not name is not kept, and an answer with no day (\"i'll check the schedule\") still leaves it asked",
    report: REPORT,
    status: "fixed", // Holds with the flag off too: no date was ever filled in; this guards the new readings.
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      await firstCard(t, thread);
      const model = loopStandIn((view) =>
        lastResult(view, "propose_form")
          ? { text: "Here's the Corrective Action Form for **Tamsin**." }
          : caCard(view, t.loopOn?.() ? { follow_up_date: "2026-12-14", follow_up_evidence: evidenceFrom(view, "i'll check the schedule") } : {}),
      );
      t.loopModel!(model);
      const reply = await thread.say("i'll check the schedule");
      const facts = cardFacts(model);
      expect(facts.follow_up_on_create, JSON.stringify(facts)).toBeUndefined();
      expect(facts.follow_up_not_set).toEqual({ say_exactly: ASK });
      expect(reply.formProposal?.supportsInlineDraft).toBe(true);
      const id = await thread.create();
      expect(followUpOf(t, id)).toBeNull();
    },
  }),
  loopOnly({
    id: "dec11-follow-up-word-not-incident-date",
    title: "\"write up Tamsin Vale for being late to her shift yesterday, follow up date is 12/13/26\": 12/13 is the follow-up, never an incident date, so the card is dated and offers Create",
    report: REPORT,
    /* Fixed in this app with the flag off too: its incident-date reader already leaves out a date after "follow up date is"; the sibling app's did not. */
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
      expect(reply.formProposal?.supportsInlineDraft, JSON.stringify(facts.not_on_card)).toBe(true);
      expect(reply.formProposal?.formDate).toBe("2026-12-09");
      expect((facts.follow_up_on_create as { date?: string } | undefined)?.date).toBe("2026-12-13");
    },
  }),
  loopOnly({
    id: "dec11-no-create-button-reply-never-says-press-create",
    title: `A card with no Create button (create_offered false): its reply, "${WHERE}" and, after a plain reply, "${NO_BUTTON}" never say to press Create; each says the detail the card waits for`,
    report: REPORT,
    status: { open: "replies over a card with no Create button tell the manager to press Create" },
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      /* A card still waiting for what happened shows no Create button (awaitingIncident). */
      const first = loopStandIn((view) =>
        lastResult(view, "propose_form")
          ? { text: "Here's the Corrective Action Form for **Tamsin**.\n\nThe card above is still open; press Create when it looks right, or tell me what to change." }
          : { tool: "propose_form", input: { template_key: "dpoa", employee_id: PERSON.id } },
      );
      t.loopModel!(first);
      const shown = await thread.say("make me a corrective action for Tamsin Vale");
      expect(shown.formProposal?.supportsInlineDraft, "this card was meant to show no Create button").toBe(false);
      expect(((cardFacts(first).card as { create_offered?: boolean } | undefined))?.create_offered).toBe(false);
      expect((cardFacts(first).create_not_offered as { say_exactly?: string } | undefined)?.say_exactly).toBe(NO_ACCOUNT_LINE);
      expect(besidesLine(shown), shown.content).not.toMatch(POINTS_AT_CREATE);
      expect(shown.content).toContain(NO_ACCOUNT_LINE);

      const asked = loopStandIn(() => ({ text: "The Create button is on the Corrective Action Form card itself, above this chat — look for **Create draft** on that card and press it there." }));
      t.loopModel!(asked);
      const where = await thread.say(WHERE);
      expect(asked.views[0]?.system ?? "", "the model is not told this card shows no Create button").toContain("That card shows NO Create button yet");
      expect(besidesLine(where), where.content).not.toMatch(POINTS_AT_CREATE);
      expect(where.content).toContain(NO_ACCOUNT_LINE);

      const none = loopStandIn(() => ({ text: "Scroll down on the card itself — the button sits at the bottom of the card. Try refreshing the page; then press **Create draft**." }));
      t.loopModel!(none);
      const after = await thread.say(NO_BUTTON);
      expect(none.views[0]?.system ?? "", "two replies on, the chat's card is not known to have no Create button").toContain("shows NO Create button yet");
      expect(besidesLine(after), after.content).not.toMatch(POINTS_AT_CREATE);
      expect(after.content).toContain(NO_ACCOUNT_LINE);
    },
  }),
  loopOnly({
    id: "dec11-create-form-button-after-plain-replies-rebuilds-card",
    title: `"${BUTTON}" after two plain replies: the chat's card is found (not only the last reply's) and comes back ready, with its Create draft button`,
    report: REPORT,
    status: { open: "the button turn only looks at the last reply, which has no card" },
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      await firstCard(t, thread);
      await nextShiftAnswer(t, thread);
      await plainTurn(t, thread, WHERE, "The card is above this chat.");
      await plainTurn(t, thread, "when did she sign the attendance policy", "I don't have a record of when Tamsin signed the Attendance Policy.");
      /* The model first answers in words; the app's check hands the turn back, and then it proposes the card again. */
      const model = loopStandIn((view) => {
        if (lastResult(view, "propose_form")) return { text: "Here's the Corrective Action Form for **Tamsin** again. Press **Create draft** on it to save the draft." };
        if ((view.turns.at(-1)?.text ?? "").includes("[app check]")) return caCard(view, { what_happened: `${ACCOUNT} Tamsin's next scheduled shift is Sunday, Dec 13.`, payroll_deduct: "no", payroll_evidence: evidenceFrom(view, "payroll deduct does not apply", 3) });
        return { text: "The Corrective Action Form for **Tamsin** is the card already on your screen from earlier in this conversation." };
      });
      t.loopModel!(model);
      const reply = await thread.say(BUTTON);
      expect(model.views[0]?.system ?? "", "the button turn does not know the chat's card").toContain("from earlier in this chat");
      expect(reply.formProposal?.templateKey, `no card came back:\n${reply.content}`).toBe("dpoa");
      expect(reply.formProposal?.supportsInlineDraft).toBe(true);
      expect((cardFacts(model).follow_up_on_create as { date?: string } | undefined)?.date).toBe("2026-12-13");
      const id = await thread.create();
      expect(followUpOf(t, id)).toBe("2026-12-13");
    },
  }),
  loopOnly({
    id: "dec11-create-form-button-after-plain-replies-asks-missing",
    title: `"${BUTTON}" after a plain reply, over a card still waiting for what happened: the reply asks for that, never "press Create draft"`,
    report: REPORT,
    status: { open: "the button turn does not see the chat's card, and the reply sends the manager to a Create button that is not there" },
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      t.loopModel!(loopStandIn((view) => (lastResult(view, "propose_form") ? { text: "Here's the Corrective Action Form for **Tamsin**." } : { tool: "propose_form", input: { template_key: "dpoa", employee_id: PERSON.id } })));
      await thread.say("make me a corrective action for Tamsin Vale");
      await plainTurn(t, thread, "ok one sec", "Take your time.");
      const model = loopStandIn((view) =>
        lastResult(view, "propose_form")
          ? { text: "Here's the Corrective Action Form for **Tamsin**. Press **Create draft** on it to save the draft." }
          : { tool: "propose_form", input: { template_key: "dpoa", employee_id: PERSON.id } },
      );
      t.loopModel!(model);
      const reply = await thread.say(BUTTON);
      expect(model.views[0]?.system ?? "").toContain("from earlier in this chat");
      expect(model.views[0]?.system ?? "").toContain(NO_ACCOUNT_LINE);
      expect(reply.formProposal?.supportsInlineDraft).toBe(false);
      expect(besidesLine(reply), reply.content).not.toMatch(POINTS_AT_CREATE);
      expect(reply.content).toContain(NO_ACCOUNT_LINE);
    },
  }),
];
